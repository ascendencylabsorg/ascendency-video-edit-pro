import { describe, expect, test } from "bun:test";
/* eslint-disable opencut/prefer-object-params -- fixtures read best positionally. */
import { parseOtio } from "../validate";

const range = (start: number, duration: number) => ({
	OTIO_SCHEMA: "TimeRange.1",
	start_time: { OTIO_SCHEMA: "RationalTime.1", value: start, rate: 24 },
	duration: { OTIO_SCHEMA: "RationalTime.1", value: duration, rate: 24 },
});

const external = (name: string) => ({
	OTIO_SCHEMA: "ExternalReference.1",
	name,
	target_url: `file:///Volumes/Media/${name}`,
	available_range: null,
	available_image_bounds: null,
	metadata: {},
});

const clip = ({
	name,
	schema = "Clip.2",
	sourceStart = 0,
	sourceDuration = 48,
}: {
	name: string;
	schema?: string;
	sourceStart?: number;
	sourceDuration?: number;
}) => ({
	OTIO_SCHEMA: schema,
	name,
	source_range: range(sourceStart, sourceDuration),
	media_references: { DEFAULT_MEDIA: external(name) },
	active_media_reference_key: "DEFAULT_MEDIA",
	effects: [],
	markers: [],
	enabled: true,
	metadata: {},
});

const gap = (duration: number) => ({
	OTIO_SCHEMA: "Gap.1",
	name: "",
	source_range: range(0, duration),
	effects: [],
	markers: [],
	enabled: true,
	metadata: {},
});

const track = (children: unknown[], name = "V1") => ({
	OTIO_SCHEMA: "Track.1",
	name,
	kind: "Video",
	source_range: null,
	effects: [],
	markers: [],
	enabled: true,
	metadata: {},
	children,
});

const timeline = ({
	children = [],
	tracks = {
		OTIO_SCHEMA: "Stack.1",
		name: "tracks",
		source_range: null,
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
		children,
	},
	metadata = {},
	schema = "Timeline.1",
}: {
	children?: unknown[];
	tracks?: Record<string, unknown>;
	metadata?: Record<string, unknown>;
	schema?: string;
} = {}) => ({
	OTIO_SCHEMA: schema,
	name: "Test",
	global_start_time: null,
	tracks,
	metadata,
});

/** `depth` nested objects ending in a string. */
function chain(depth: number): unknown {
	let node: unknown = "leaf";
	for (let index = 0; index < depth; index++) node = { child: node };
	return node;
}

const parse = (value: unknown) => parseOtio(JSON.stringify(value));

describe("parseOtio", () => {
	test("rejects text that is not JSON", () => {
		const result = parseOtio("{ not json");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toBe("This file is not valid OpenTimelineIO JSON.");
	});

	test("rejects JSON without a timeline", () => {
		const result = parse(JSON.stringify({ OTIO_SCHEMA: "Clip.2" }));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toBe("This file does not contain an OTIO timeline.");
	});

	test("requires a versioned Timeline schema on the root", () => {
		const result = parse(timeline({ schema: "Timeline" }));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toBe("This file does not contain an OTIO timeline.");
	});

	test("accepts any schema version", () => {
		const result = parse(
			timeline({
				schema: "Timeline.2",
				children: [track([clip({ name: "A.mp4", schema: "Clip.1" })])],
			}),
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.timeline.tracks.children[0]?.children[0]).toMatchObject({
			OTIO_SCHEMA: "Clip.1",
		});
	});

	test("skips a nested stack on a track", () => {
		const compound = {
			OTIO_SCHEMA: "Stack.1",
			name: "compound",
			source_range: null,
			effects: [],
			markers: [],
			enabled: true,
			metadata: {},
			children: [track([clip({ name: "inner.mp4" })], "inner")],
		};
		const result = parse(
			timeline({
				children: [
					track([
						clip({ name: "A.mp4" }),
						gap(24),
						compound,
						clip({ name: "B.mov" }),
					]),
				],
			}),
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.warnings).toEqual([
			"Skipped a nested stack (compound clip) on track V1.",
		]);
		expect(
			result.timeline.tracks.children[0]?.children.map(
				(item) => item.OTIO_SCHEMA,
			),
		).toEqual(["Clip.2", "Gap.1", "Clip.2"]);
	});

	test("skips an item with an unknown schema, naming it", () => {
		const result = parse(
			timeline({
				children: [
					track([
						clip({ name: "A.mp4" }),
						{ OTIO_SCHEMA: "Effect.1", name: "glow" },
					]),
				],
			}),
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.warnings).toEqual([
			"Skipped an unsupported item (Effect.1) on track V1.",
		]);
	});

	test("accepts depth 64 and rejects depth 65", () => {
		const ok = parse(timeline({ metadata: { deep: chain(62) } }));
		expect(ok.ok).toBe(true);

		const tooDeep = parse(timeline({ metadata: { deep: chain(63) } }));
		expect(tooDeep.ok).toBe(false);
		if (tooDeep.ok) return;
		expect(tooDeep.error).toBe("Timeline is too large to import.");
	});

	test("rejects a timeline with more than 100,000 objects", () => {
		const items = Array.from({ length: 100_001 }, (_, index) => ({ index }));
		const result = parse(timeline({ metadata: { items } }));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toBe("Timeline is too large to import.");
	});

	test("rejects a file over the character cap without parsing it", () => {
		const result = parseOtio(" ".repeat(50_000_001));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toBe("File is too large to import.");
	});
});
