import { z } from "../../utils/zod";

/**
 * The agent bridge protocol: JSON messages over a WebSocket between the editor tab and a local companion process.
 * The companion exposes the editor to an agent (Claude Code, Codex, any MCP client) as a small set of tools; every
 * edit still goes through the edit gateway, waits for the person to accept, and can never change protection.
 */

export const BRIDGE_DEFAULT_PORT = 47827;
export const BRIDGE_PATH = "/bridge";
export const BRIDGE_PROTOCOL_VERSION = 1;

export const AGENT_TOOLS = [
	"get_project_context",
	"list_looks",
	"list_library",
	"validate_edit_plan",
	"propose_edit_plan",
	"get_edit_history",
	"list_bookmarks",
	"get_playhead",
	"list_clips",
	"get_selection",
	"list_transitions",
	"list_transition_presets",
	"get_timeline_summary",
] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

export type BrowserToCompanion =
	| { type: "hello"; protocol: number; pairingCode: string; client: string }
	| { type: "response"; id: string; ok: true; result: unknown }
	| { type: "response"; id: string; ok: false; error: string }
	| { type: "bye"; reason: string };

export type CompanionToBrowser =
	| { type: "welcome"; agentName: string; sessionId: string }
	| { type: "rejected"; reason: string }
	| {
			type: "request";
			id: string;
			tool: AgentTool;
			args: Record<string, unknown>;
	  }
	| { type: "bye"; reason: string };

export function isAgentTool(value: unknown): value is AgentTool {
	return (
		typeof value === "string" &&
		(AGENT_TOOLS as readonly string[]).includes(value)
	);
}

const EDIT_PLAN_GUIDE = [
	'Pass {plan:{schemaVersion:1,id:"unique-plan-id",projectId:context.projectId,baseRevisionId:context.revisionId,idempotencyKey:"unique-request-key",purpose:"What the person will see",operations:[...],evidence:[]}}.',
	"Use a fresh get_project_context response for projectId, revisionId, track IDs and element IDs. A plan has 1–400 operations and bounded text and numeric values; unknown fields are rejected. Send at most 1 MiB of plan JSON.",
	"All operation times are seconds on the ORIGINAL timeline from that context, including move destinations, captions and punch-ins. First stage captions, punch-ins and parameter/look edits in list order. Then stage moves in list order, carrying those edits with their original material. Finally remove the union of original cut ranges, remapped through the moves; a cut can remove moved material. Without moves, cuts ripple right to left. Do not pre-adjust any times for moves or cuts.",
	'move_range: {kind:"move_range",startSeconds:12.5,endSeconds:16.5,toSeconds:0}. Moves [startSeconds,endSeconds) on ALL tracks, including captions and audio, inserting before the original toSeconds boundary (0 is a cold open; original duration appends to existing material, before any new caption extending beyond it). Intervening content shifts; a move removes no time. For a single move to a later boundary, the moved span starts at toSeconds minus its length. Range and destination must fit the original timeline; minimum span is 0.001 s. A destination within [startSeconds,endSeconds] is a no-op. Multiple moves gather the selected original material in its current playback order. Edge crossings split with source trims, retime and animation curves preserved. Any changed timing of protected elements or roles is refused, even with the timing lock off. Plans leaving a trailing gap on every track are refused because the editor cannot retain empty duration after its last element.',
	'cut_range: {kind:"cut_range",startSeconds:3.2,endSeconds:4.05,audioCrossfadeSeconds:0.03}. audioCrossfadeSeconds defaults to 0.03; zero explicitly disables join fades. Crossfades overlap an outgoing audio source handle with the incoming fade-in; if no source handle is available, short edge fades prevent discontinuities. jCutSeconds accepts 0–0.4, but positive values are currently refused because picture and source audio cannot yet be trimmed independently. Removes [startSeconds,endSeconds) on ALL tracks, splitting edge-crossing elements and shifting everything later left, including text and audio. Overlapping cuts remove their union once. Cutting, moving or changing protected material is refused.',
	'insert_media: {kind:"insert_media",source:{library:"pop-text"},startSeconds:1.5,durationSeconds:0.4,volumeDb:-6,fadeInSeconds:0.01,fadeOutSeconds:0.05,trimStartSeconds:0}. Alternatively source:{assetId:"PROJECT_ASSET_ID"} references existing project media. Use list_library for exact bundled IDs or context.mediaAssets for existing assets. Audio uses audio tracks; images/video use video overlay tracks. Omit track or use "new" for a plan-created track, or choose a matching existing context.audioTracks/context.overlayTracks ID. Optional position:{x:0..1,y:0..1} is canvas-relative and scale is an absolute linked scale for images/video. Library files are prepared without project writes, checked against their manifest, then imported in the same undo step as accepted timeline changes.',
	'duck_music: {kind:"duck_music",target:{trackId:"MUSIC_TRACK",elementId:"MUSIC_ELEMENT"},underSpeech:true,reductionDb:12,attackSeconds:0.1,releaseSeconds:0.3,speechSpans:[{start:1,end:2.4}]}. Supply transcript speech spans on the ORIGINAL timeline. It writes the music element volume keyframes under speech; reductionDb is 6–18, attackSeconds/releaseSeconds are 0.001–10, and speechSpans requires 1–10000 positive spans. Only audio elements are supported.',
	'insert_text: {kind:"insert_text",startSeconds:0,durationSeconds:1.5,content:"STOP SCROLLING",style:{preset:"captions_bold"},animation:"pop"}. Creates real text and animation keyframes. Omit track or use track:"new" to reuse one dedicated text track created for this plan; otherwise provide an existing text track ID from context.textTracks.',
	'insert_caption_line: {kind:"insert_caption_line",words:[{text:"KEEP",startSeconds:0,endSeconds:0.4},{text:"GOING",startSeconds:0.4,endSeconds:0.9,emphasis:"#E93323"}],style:{preset:"karaoke_fill",fontFamily:"Archivo"},highlight:{color:"#E93323",mode:"fill"},position:{x:0.5,y:0.75},animation:"pop"}. The full phrase stays visible from the first word start until the last word end. Words must be chronological, nonoverlapping and have positive durations. Highlight is active on [startSeconds,endSeconds), changes exactly at each word start, and is absent in gaps. Modes: fill recolours the active word, box draws a rounded coloured box behind it, scale enlarges it 1.15 times. Permanent word emphasis overrides fill colour; box and scale retain that emphasis. Omitted highlight uses #E93323 and the preset mode. Track selection is the same as insert_text.',
	"Caption position uses normalized top-left coordinates and defaults to {x:0.5,y:0.75}. Optional avoid:{x,y,w,h} supplies a normalized face rectangle: insert_caption_line moves the caption clear of that region, or refuses it if there is no safe placement. It does not detect faces automatically.",
	'Text presets are data-driven: captions_bold, karaoke_fill and karaoke_box use Archivo, uppercase white text, fontSize:3.4, at {x:0.5,y:0.72}. karaoke_fill uses an accent fill and karaoke_box an accent box for timed captions. hook_title uses fontSize:4.6 at {x:0.5,y:0.26} and needs 2–5 words, wrapped at most two words per line for insert_text. Every preset accepts fontFamily, for example style:{preset:"karaoke_box",fontFamily:"Archivo"}. Outline and shadow are enabled; the full-caption background pill is off by default. animation accepts "none", "pop", "fade" or "slide_up" and defaults to pop. Timed captions animate the phrase entrance once, not every word.',
	'Instead of a preset, provide one or more explicit style fields: fontFamily (1–100 characters), fontSize:1..30 (editor units: rendered pixels = fontSize * canvasHeight / 90), fontWeight:"normal"|"bold"|"800"|"900", color:"#RRGGBB", uppercase:boolean, alignment:"left"|"center"|"right", backgroundColor:"#RRGGBB", backgroundOpacity:0..1 and position:{x:0..1,y:0..1} measured from the canvas top-left. Omitted explicit fields use captions_bold defaults. Geometric sans fonts (including Futura, Montserrat, Poppins, Jost and Avenir) and Kaushan Script are refused by text insertion and set_params. Only when the person explicitly names a banned font may the operation include allowBannedFont:true.',
	'insert_text content is a string of 1–1000 characters after trimming. startSeconds is 0–86400, durationSeconds is 0.01–3600, and their sum must not exceed 86400. Optional emphasis:{word:"STOP",color:"#ffff00"} or an array of such entries colours matching words inline, preserving the full phrase. Optional stroke:{enabled,color,width} uses width in em; shadow:{enabled,color,blur,offsetX,offsetY} uses em; background:{enabled,color,opacity} controls the full-caption pill.',
	'punch_in: {kind:"punch_in",target:{trackId:"TRACK_ID",elementId:"VIDEO_ID"},startSeconds:12.4,durationSeconds:0.8,scale:1.25,easing:"ease_in_out",returnToOriginal:true}. Video only, within that element’s original span; scale is an absolute 1.05–1.6, always linked equally on X and Y. Unequal existing X/Y scales or curves are refused: link them first. The pre-span scale curve is preserved. easing is "linear" or "ease_in_out". By default it returns to 1.0 within the span; returnToOriginal:false holds the zoom after the span. This return/hold replaces the scale until the next existing key or subsequent punch; other future keys are retained.',
	'set_background: {kind:"set_background",target:{trackId:"TRACK_ID",elementId:"VIDEO_ID"},blur:0.6,dim:0.3,desaturate:0,subjectExposure:0,subjectContrast:0}. Video only. blur, dim and desaturate are 0–1; subjectExposure and subjectContrast are -1–1. Omitted values reset to zero. Replaces the existing background settings and their animations; all zeros disables the visible adjustment. Person segmentation runs locally. insert_text place:"behind_subject" is not supported.',
	'Existing operations remain available: {kind:"apply_look",target:{trackId:"TRACK_ID",elementId:"ELEMENT_ID"},look:{id:"warm_analogue",version:1},parameters:{strength:0.65},scope:"footage_only"}; {kind:"remove_look",target:{trackId:"TRACK_ID",elementId:"ELEMENT_ID"}}; {kind:"set_params",target:{trackId:"TRACK_ID",elementId:"ELEMENT_ID"},params:{opacity:0.8}}. Use list_looks for registered looks and only real editor parameter keys.',
	"Every operation validates and stages on detached tracks before protection checks and preview. The person accepts or discards the whole proposal; accepting creates one undo step. You cannot change protection.",
].join("\n");

/** Descriptions the agent sees. They state the rules the gateway enforces regardless of what the agent sends. */
export const TOOL_DESCRIPTIONS: Record<AgentTool, string> = {
	get_project_context:
		"Read the open project and active scene: projectId, revisionId, canvasSize {width,height} in pixels, durationSeconds (end of the last element on any track), textTracks (id, name, hidden, elementIds, including empty tracks), audioTracks (id, name, muted, elementIds), overlayTracks (video/image tracks), mediaAssets (id, name, type, durationSeconds), library (bundled ids, duration, licence), every element (elementId, trackId, type, name, startSeconds, durationSeconds, current look), selection, protection and supported operations. Call this first; use revisionId as baseRevisionId and plan all times on this original timeline.",
	list_library:
		"List bundled sound effects and redistributable music, including id, kind, duration in seconds, site file path and licence provenance. Use the exact id in insert_media.source.library. Unknown licence means the supplied sidecar makes no redistribution claim.",
	list_looks:
		"List the registered cinematic looks with their keys and descriptions.",
	validate_edit_plan: `Dry-run an edit plan against the current project. Returns the exact changes in editorial language, or the issues that prevent it. Changes nothing.\n${EDIT_PLAN_GUIDE}`,
	propose_edit_plan: `Show an edit plan to the person: it is previewed in their viewer with your rationale, and waits until they accept or discard it (up to 10 minutes). Add rationale:["Short reason"] beside plan. Returns their decision and, if accepted, the new revision.\n${EDIT_PLAN_GUIDE}`,
	get_edit_history:
		"Read the journal of edits applied through the director and agents in this project.",
	list_bookmarks:
		"List the active scene's bookmarks, oldest first: seconds on the timeline, note and color (null when unset). Read-only; changes nothing.",
	get_playhead:
		"Read where the playhead is: seconds from the start of the timeline, and durationSeconds of the whole timeline. Read-only; changes nothing.",
	list_clips:
		"List the clips on the main track, in timeline order: id, type, startSeconds and durationSeconds. Read-only; changes nothing.",
	get_selection:
		"Read which clips the user has selected: count, and each clip's trackId and elementId in selection order. Read-only; changes nothing.",
	list_transitions:
		"List the transitions on the main track in timeline order: the clip each follows (afterClipId), presetId, atSeconds (the cut), durationSeconds and overlap. Read-only; changes nothing.",
	list_transition_presets:
		"List the transitions this editor offers: id, name, category, defaultSeconds and overlap (whether it overlaps the two clips). Read-only; changes nothing.",
	get_timeline_summary:
		"Read a one-call summary of the timeline: durationSeconds, mainClipCount, transitionCount and bookmarkCount. Read-only; changes nothing.",
};

/** Validates every message the editor receives from the companion: a system boundary, so nothing is trusted. */
export const companionMessageSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("welcome"),
		agentName: z.string().min(1).max(100),
		sessionId: z.string().min(1).max(100),
	}),
	z.object({ type: z.literal("rejected"), reason: z.string().max(500) }),
	z.object({
		type: z.literal("request"),
		id: z.string().min(1).max(100),
		tool: z.enum(AGENT_TOOLS),
		args: z.record(z.string(), z.unknown()),
	}),
	z.object({ type: z.literal("bye"), reason: z.string().max(500) }),
]);

/** What the companion accepts from the editor. Validated at runtime: a paired client is still untrusted input. */
export const browserMessageSchema = z.union([
	z
		.object({
			type: z.literal("hello"),
			protocol: z.number().int(),
			pairingCode: z.string().regex(/^\d{6}$/),
			client: z.string().max(200),
		})
		.strict(),
	z
		.object({
			type: z.literal("response"),
			id: z.string().min(1).max(100),
			ok: z.literal(true),
			result: z.unknown(),
		})
		.strict(),
	z
		.object({
			type: z.literal("response"),
			id: z.string().min(1).max(100),
			ok: z.literal(false),
			error: z.string().max(2000),
		})
		.strict(),
	z.object({ type: z.literal("bye"), reason: z.string().max(500) }).strict(),
]);

/** A JSON-RPC 2.0 request or notification from the agent over stdio. */
export const mcpRequestSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.union([z.string().max(200), z.number().int()]).optional(),
	method: z.string().min(1).max(200),
	params: z.record(z.string(), z.unknown()).optional(),
});
