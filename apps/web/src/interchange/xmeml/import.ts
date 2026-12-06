import { edlToOtio, type EdlEvent } from "@/interchange/edl/import";
import { parseXml } from "@/interchange/fcpxml/parse-xml";
import type {
	OtioGap,
	OtioRationalTime,
	OtioStack,
	OtioTimeline,
	OtioTrack,
	OtioTrackItem,
} from "@/interchange/otio/types";

/**
 * One clipitem as the frames and media name the EDL's event shape holds, so
 * the timeline is built the same way for both interchange files. The section
 * and track number are kept too, so a multi-track sequence keeps its
 * arrangement instead of collapsing onto one track.
 */
export interface XmemlEvent extends EdlEvent {
	trackKind: "video" | "audio";
	/** 1-based order of the track within its `<video>` or `<audio>` section. */
	trackIndex: number;
}

export type ParseXmemlResult =
	| {
			ok: true;
			title: string;
			fps: number;
			events: XmemlEvent[];
			warnings: string[];
	  }
	| { ok: false; error: string };

const NO_SEQUENCE_ERROR = "This XML file has no sequence.";
const TRANSITION_WARNING = "Skipped a clip next to a transition: ";
const DEFAULT_TITLE = "Imported timeline";
/** A sequence with no rate of its own is read at the rate the EDL reader uses. */
const DEFAULT_FPS = 30;

/**
 * The smallest XML tree the xmeml fields need: names, attributes, nesting and
 * the text between tags. FCPXML keeps its timing in attributes, so the shared
 * reader drops text; every xmeml value is text, so it is read here. `parseXml`
 * still decides whether the file is XML at all and enforces the size caps.
 */
interface XmemlNode {
	name: string;
	attributes: Map<string, string>;
	text: string;
	children: XmemlNode[];
}

const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = /&(#x[0-9A-Fa-f]+|#\d+|[A-Za-z]+);/g;

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
};

function codePointText({ code }: { code: number }): string | undefined {
	if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return undefined;
	try {
		return String.fromCodePoint(code);
	} catch {
		return undefined;
	}
}

/** Only the five predefined entities and numeric references, ever. */
function decodeText({ raw }: { raw: string }): string {
	if (!raw.includes("&")) return raw;
	return raw.replace(ENTITY, (whole, body: string) => {
		const named = NAMED_ENTITIES[body];
		if (named !== undefined) return named;
		const hex = body.startsWith("#x") || body.startsWith("#X");
		const digits = hex ? body.slice(2) : body.slice(1);
		if (!hex && !body.startsWith("#")) return whole;
		const code = Number.parseInt(digits, hex ? 16 : 10);
		if (!Number.isFinite(code)) return whole;
		return codePointText({ code }) ?? whole;
	});
}

function readAttributes({ source }: { source: string }): Map<string, string> {
	const attributes = new Map<string, string>();
	for (const match of source.matchAll(ATTRIBUTE)) {
		const key = match[1];
		if (key === undefined || attributes.has(key)) continue;
		attributes.set(key, decodeText({ raw: match[2] ?? match[3] ?? "" }));
	}
	return attributes;
}

function appendText({ stack, raw }: { stack: XmemlNode[]; raw: string }): void {
	if (raw.length === 0) return;
	const open = stack[stack.length - 1];
	if (open === undefined) return;
	open.text += raw;
}

/**
 * The text-carrying half of the document. Tolerant by design: `parseXml`
 * already rejected anything malformed, so a stray tag here only ends the read
 * with what was found so far.
 */
function readDocument({ text }: { text: string }): XmemlNode | undefined {
	const stack: XmemlNode[] = [];
	let root: XmemlNode | undefined;
	let index = 0;

	while (index < text.length) {
		const open = text.indexOf("<", index);
		appendText({
			stack,
			raw: text.slice(index, open === -1 ? text.length : open),
		});
		if (open === -1) break;
		index = open;

		if (text.startsWith("<!--", index)) {
			const end = text.indexOf("-->", index + 4);
			if (end === -1) break;
			index = end + 3;
			continue;
		}

		if (text.startsWith("<![CDATA[", index)) {
			const end = text.indexOf("]]>", index + 9);
			if (end === -1) break;
			appendText({ stack, raw: text.slice(index + 9, end) });
			index = end + 3;
			continue;
		}

		if (text.startsWith("<?", index)) {
			const end = text.indexOf("?>", index + 2);
			if (end === -1) break;
			index = end + 2;
			continue;
		}

		if (text.startsWith("<!", index)) {
			const end = text.indexOf(">", index + 2);
			if (end === -1) break;
			index = end + 1;
			continue;
		}

		const close = text.indexOf(">", index + 1);
		if (close === -1) break;
		const tag = text.slice(index + 1, close);
		index = close + 1;

		if (tag.startsWith("/")) {
			stack.pop();
			continue;
		}

		const selfClosing = tag.endsWith("/");
		const body = selfClosing ? tag.slice(0, -1) : tag;
		const split = body.search(/\s/);
		const node: XmemlNode = {
			name: split === -1 ? body : body.slice(0, split),
			attributes: readAttributes({
				source: split === -1 ? "" : body.slice(split),
			}),
			text: "",
			children: [],
		};

		const parent = stack[stack.length - 1];
		if (parent === undefined) {
			if (root === undefined) root = node;
		} else {
			parent.children.push(node);
		}
		if (!selfClosing) stack.push(node);
	}

	return root;
}

function textOf({ node }: { node: XmemlNode | undefined }): string {
	return node === undefined ? "" : decodeText({ raw: node.text }).trim();
}

function childNamed({
	node,
	name,
}: {
	node: XmemlNode;
	name: string;
}): XmemlNode | undefined {
	return node.children.find((child) => child.name === name);
}

function childrenNamed({
	node,
	name,
}: {
	node: XmemlNode;
	name: string;
}): XmemlNode[] {
	return node.children.filter((child) => child.name === name);
}

/** Text of the first `name` child, or `""` when there is none. */
function childText({
	node,
	name,
}: {
	node: XmemlNode | undefined;
	name: string;
}): string {
	if (node === undefined) return "";
	return textOf({ node: childNamed({ node, name }) });
}

/** Every descendant named `name`, in document order. */
function findAll({
	node,
	name,
}: {
	node: XmemlNode;
	name: string;
}): XmemlNode[] {
	const found: XmemlNode[] = [];
	const queue: XmemlNode[] = [];
	for (const child of node.children) queue.push(child);

	let index = 0;
	while (index < queue.length) {
		const current = queue[index];
		index += 1;
		if (current === undefined) continue;
		if (current.name === name) found.push(current);
		for (const child of current.children) queue.push(child);
	}

	return found;
}

function findFirst({
	node,
	name,
}: {
	node: XmemlNode;
	name: string;
}): XmemlNode | undefined {
	return findAll({ node, name })[0];
}

/** `file://localhost/Media/clip.mp4` -> `clip.mp4`. */
function baseName({ value }: { value: string }): string {
	const cleaned = value.split(/[?#]/)[0] ?? value;
	const segments = cleaned.replaceAll("\\", "/").split("/");
	const last = segments[segments.length - 1] ?? "";
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
}

/** A whole frame count, or undefined for anything that is not one. */
function framesOf({ raw }: { raw: string }): number | undefined {
	const match = /^-?\d+$/.exec(raw.trim());
	if (match === null) return undefined;
	const frames = Number(match[0]);
	return Number.isFinite(frames) ? frames : undefined;
}

/**
 * File id -> the media name it was first declared with. Premiere and Resolve
 * write a full <file> once and a bare <file id="…"/> for every later use.
 */
function fileNamesOf({
	document,
}: {
	document: XmemlNode;
}): Map<string, string> {
	const names = new Map<string, string>();
	for (const file of findAll({ node: document, name: "file" })) {
		const id = file.attributes.get("id");
		if (id === undefined || id.length === 0 || names.has(id)) continue;
		const name =
			childText({ node: file, name: "name" }) ||
			baseName({ value: childText({ node: file, name: "pathurl" }) });
		if (name.length > 0) names.set(id, name);
	}
	return names;
}

/** What a clipitem's <file> says its media is called, or `""`. */
function mediaNameOf({
	file,
	files,
}: {
	file: XmemlNode | undefined;
	files: ReadonlyMap<string, string>;
}): string {
	if (file === undefined) return "";
	const named = childText({ node: file, name: "name" });
	if (named.length > 0) return named;
	const fromUrl = baseName({
		value: childText({ node: file, name: "pathurl" }),
	});
	if (fromUrl.length > 0) return fromUrl;
	const id = file.attributes.get("id");
	if (id === undefined) return "";
	return files.get(id) ?? "";
}

/** Sequence rate: a whole timebase, and 1000/1001 when it is flagged NTSC. */
function rateOf({ sequence }: { sequence: XmemlNode }): number {
	const rate = childNamed({ node: sequence, name: "rate" });
	const timebase = framesOf({
		raw: childText({ node: rate, name: "timebase" }),
	});
	if (timebase === undefined || timebase <= 0) return DEFAULT_FPS;
	const ntsc = childText({ node: rate, name: "ntsc" }).toUpperCase() === "TRUE";
	return ntsc ? (timebase * 1000) / 1001 : timebase;
}

interface TrackReadInput {
	media: XmemlNode | undefined;
	kind: "video" | "audio";
	files: ReadonlyMap<string, string>;
	events: XmemlEvent[];
	warnings: string[];
}

/** Every video track, then every audio track, in the order the file lists them. */
function addTrackEvents({
	media,
	kind,
	files,
	events,
	warnings,
}: TrackReadInput): void {
	const section =
		media === undefined ? undefined : childNamed({ node: media, name: kind });
	if (section === undefined) return;

	const tracks = childrenNamed({ node: section, name: "track" });
	for (const [position, track] of tracks.entries()) {
		const trackIndex = position + 1;
		for (const clipitem of childrenNamed({ node: track, name: "clipitem" })) {
			const file = childNamed({ node: clipitem, name: "file" });
			const mediaName = mediaNameOf({ file, files });
			const name = childText({ node: clipitem, name: "name" }) || mediaName;
			const recordIn = framesOf({
				raw: childText({ node: clipitem, name: "start" }),
			});
			const recordOut = framesOf({
				raw: childText({ node: clipitem, name: "end" }),
			});

			// -1 marks a clip that touches a transition; we only place cuts.
			if (recordIn === -1 || recordOut === -1) {
				warnings.push(`${TRANSITION_WARNING}${name}`);
				continue;
			}

			events.push({
				number: events.length + 1,
				reel: mediaName || name,
				track: kind === "video" ? "V" : "A",
				trackKind: kind,
				trackIndex,
				sourceIn:
					framesOf({ raw: childText({ node: clipitem, name: "in" }) }) ?? 0,
				sourceOut:
					framesOf({ raw: childText({ node: clipitem, name: "out" }) }) ?? 0,
				recordIn: recordIn ?? 0,
				recordOut: recordOut ?? 0,
				clipName: name.length > 0 ? name : null,
			});
		}
	}
}

/**
 * Final Cut Pro 7 XML ("xmeml") in, the cuts it describes out. The root must
 * be <xmeml> holding a <sequence>; times are whole frames at the sequence
 * rate. Pure: reads only its argument and reports what it left behind.
 */
export function parseXmeml({ text }: { text: string }): ParseXmemlResult {
	const parsed = parseXml(text);
	if (!parsed.ok) return { ok: false, error: parsed.error };

	const document = readDocument({ text });
	if (document === undefined || document.name !== "xmeml") {
		return { ok: false, error: NO_SEQUENCE_ERROR };
	}
	const sequence = findFirst({ node: document, name: "sequence" });
	if (sequence === undefined) return { ok: false, error: NO_SEQUENCE_ERROR };

	const title = childText({ node: sequence, name: "name" }) || DEFAULT_TITLE;
	const files = fileNamesOf({ document });
	const media = childNamed({ node: sequence, name: "media" });
	const events: XmemlEvent[] = [];
	const warnings: string[] = [];

	addTrackEvents({ media, kind: "video", files, events, warnings });
	addTrackEvents({ media, kind: "audio", files, events, warnings });

	return { ok: true, title, fps: rateOf({ sequence }), events, warnings };
}

function rational({
	frames,
	fps,
}: {
	frames: number;
	fps: number;
}): OtioRationalTime {
	return { OTIO_SCHEMA: "RationalTime.1", value: frames, rate: fps };
}

function gap({ frames, fps }: { frames: number; fps: number }): OtioGap {
	return {
		OTIO_SCHEMA: "Gap.1",
		name: "",
		source_range: {
			OTIO_SCHEMA: "TimeRange.1",
			start_time: rational({ frames: 0, fps }),
			duration: rational({ frames, fps }),
		},
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
	};
}

/** One `<track>` of the sequence, with the cuts the file listed on it. */
interface EventGroup {
	kind: "video" | "audio";
	index: number;
	events: XmemlEvent[];
}

/**
 * The events of each sequence track: video tracks first, then audio, each
 * section in file order. Clips keep the track they were written on.
 */
function trackGroups({ events }: { events: XmemlEvent[] }): EventGroup[] {
	const groups = new Map<string, EventGroup>();
	for (const event of events) {
		const key = `${event.trackKind}:${event.trackIndex}`;
		let group = groups.get(key);
		if (group === undefined) {
			group = { kind: event.trackKind, index: event.trackIndex, events: [] };
			groups.set(key, group);
		}
		group.events.push(event);
	}
	return [...groups.values()].sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === "video" ? -1 : 1;
		return a.index - b.index;
	});
}

function trackName({ group }: { group: EventGroup }): string {
	if (group.kind === "audio") return `Audio ${group.index}`;
	return group.index <= 1 ? "Main" : `Video ${group.index}`;
}

/** The earliest record frame any track starts on; every track counts from it. */
function originOf({ events }: { events: XmemlEvent[] }): number {
	let origin = events[0]?.recordIn ?? 0;
	for (const event of events) origin = Math.min(origin, event.recordIn);
	return origin;
}

/**
 * One sequence track as OTIO, built by the EDL reader so an xmeml and an EDL
 * land in the editor the same way. The EDL matches media by the name on its
 * reference, so the file name goes there and each clip's own name is restored
 * afterwards; a track that starts later than the sequence gets a leading gap.
 */
function trackFromGroup({
	group,
	fps,
	origin,
}: {
	group: EventGroup;
	fps: number;
	origin: number;
}): OtioTrack {
	const ordered = [...group.events].sort((a, b) => a.recordIn - b.recordIn);
	const built = edlToOtio({
		title: trackName({ group }),
		events: ordered.map((event) => ({ ...event, clipName: event.reel })),
		fps,
	});
	const base = built.tracks.children[0];
	const children: OtioTrackItem[] =
		base === undefined ? [] : [...base.children];

	const lead = (ordered[0]?.recordIn ?? origin) - origin;
	if (lead > 0) children.unshift(gap({ frames: lead, fps }));

	let nextEvent = 0;
	for (const child of children) {
		if (child.OTIO_SCHEMA !== "Clip.2") continue;
		const event = ordered[nextEvent];
		nextEvent += 1;
		if (event !== undefined) child.name = event.clipName ?? event.reel;
	}

	return {
		OTIO_SCHEMA: "Track.1",
		name: trackName({ group }),
		kind: group.kind === "video" ? "Video" : "Audio",
		source_range: null,
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
		children,
	};
}

/**
 * Every track of the sequence as its own OTIO track, video tracks first, then
 * audio; the first video track is the editor's main track. The cuts are built
 * through `edlToOtio`, so both interchange files produce the same timing.
 */
export function xmemlToOtio({
	title,
	events,
	fps,
}: {
	title: string;
	events: XmemlEvent[];
	fps: number;
}): OtioTimeline {
	const origin = originOf({ events });
	const tracks = trackGroups({ events }).map((group) =>
		trackFromGroup({ group, fps, origin }),
	);

	const stack: OtioStack = {
		OTIO_SCHEMA: "Stack.1",
		name: title,
		source_range: null,
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
		children: tracks,
	};

	return {
		OTIO_SCHEMA: "Timeline.1",
		name: title,
		global_start_time: null,
		tracks: stack,
		metadata: {},
	};
}
