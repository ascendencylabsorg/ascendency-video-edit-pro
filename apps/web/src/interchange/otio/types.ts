/**
 * OpenTimelineIO schema shapes, as plain JSON.
 *
 * Every object carries `OTIO_SCHEMA` and nothing here holds a class instance,
 * a `Date`, or an `undefined`, so the whole document survives
 * `JSON.parse(JSON.stringify(...))` unchanged.
 */

export type OtioMetadata = Record<string, unknown>;

export type OtioMarkerColor =
	| "RED"
	| "GREEN"
	| "BLUE"
	| "CYAN"
	| "MAGENTA"
	| "YELLOW"
	| "BLACK"
	| "WHITE";

export type OtioTransitionType = "SMPTE_Dissolve" | "Custom";

export interface OtioRationalTime {
	OTIO_SCHEMA: "RationalTime.1";
	value: number;
	rate: number;
}

export interface OtioTimeRange {
	OTIO_SCHEMA: "TimeRange.1";
	start_time: OtioRationalTime;
	duration: OtioRationalTime;
}

export interface OtioExternalReference {
	OTIO_SCHEMA: "ExternalReference.1";
	name: string;
	target_url: string;
	available_range: OtioTimeRange | null;
	available_image_bounds: null;
	metadata: OtioMetadata;
}

export interface OtioGeneratorReference {
	OTIO_SCHEMA: "GeneratorReference.1";
	name: string;
	generator_kind: string;
	parameters: Record<string, unknown>;
	available_range: null;
	available_image_bounds: null;
	metadata: OtioMetadata;
}

export interface OtioMissingReference {
	OTIO_SCHEMA: "MissingReference.1";
	name: string;
	available_range: null;
	available_image_bounds: null;
	metadata: OtioMetadata;
}

export type OtioMediaReference =
	| OtioExternalReference
	| OtioGeneratorReference
	| OtioMissingReference;

export interface OtioLinearTimeWarp {
	OTIO_SCHEMA: "LinearTimeWarp.1";
	name: "";
	effect_name: "LinearTimeWarp";
	time_scalar: number;
	enabled: true;
	metadata: OtioMetadata;
}

export type OtioEffect = OtioLinearTimeWarp;

export interface OtioMarker {
	OTIO_SCHEMA: "Marker.2";
	name: string;
	marked_range: OtioTimeRange;
	color: OtioMarkerColor;
	metadata: OtioMetadata;
}

export interface OtioClip {
	OTIO_SCHEMA: "Clip.2";
	name: string;
	source_range: OtioTimeRange;
	media_references: {
		DEFAULT_MEDIA: OtioMediaReference;
	};
	active_media_reference_key: "DEFAULT_MEDIA";
	effects: OtioEffect[];
	markers: OtioMarker[];
	enabled: boolean;
	metadata: OtioMetadata;
}

export interface OtioGap {
	OTIO_SCHEMA: "Gap.1";
	name: "";
	source_range: OtioTimeRange;
	effects: OtioEffect[];
	markers: OtioMarker[];
	enabled: true;
	metadata: OtioMetadata;
}

export interface OtioTransition {
	OTIO_SCHEMA: "Transition.1";
	name: string;
	transition_type: OtioTransitionType;
	in_offset: OtioRationalTime;
	out_offset: OtioRationalTime;
	enabled: true;
	metadata: OtioMetadata;
}

export type OtioTrackItem = OtioClip | OtioGap | OtioTransition;

export interface OtioTrack {
	OTIO_SCHEMA: "Track.1";
	name: string;
	kind: "Video" | "Audio";
	source_range: null;
	effects: OtioEffect[];
	markers: OtioMarker[];
	enabled: boolean;
	metadata: OtioMetadata;
	children: OtioTrackItem[];
}

export interface OtioStack {
	OTIO_SCHEMA: "Stack.1";
	name: string;
	source_range: null;
	effects: OtioEffect[];
	markers: OtioMarker[];
	enabled: true;
	metadata: OtioMetadata;
	children: OtioTrack[];
}

export interface OtioTimeline {
	OTIO_SCHEMA: "Timeline.1";
	name: string;
	global_start_time: OtioRationalTime | null;
	tracks: OtioStack;
	metadata: OtioMetadata;
}
