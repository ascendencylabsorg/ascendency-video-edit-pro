import type {
	AudioTrack,
	GraphicTrack,
	OverlayTrack,
	SceneTracks,
	TextTrack,
	TimelineElement,
	VideoTrack,
} from "@/timeline";

/** Empties an element's effect stack; elements without effects keep their identity. */
function withoutEffects<T extends TimelineElement>({
	element,
}: {
	element: T;
}): T {
	if (!("effects" in element) || element.effects === undefined) {
		return element;
	}

	return { ...element, effects: [] };
}

function isEffectClip({ element }: { element: TimelineElement }): boolean {
	return element.type === "effect";
}

function stripElements<T extends TimelineElement>({
	elements,
}: {
	elements: T[];
}): T[] {
	return elements
		.filter((element) => !isEffectClip({ element }))
		.map((element) => withoutEffects({ element }));
}

function stripVideoTrack({ track }: { track: VideoTrack }): VideoTrack {
	return { ...track, elements: stripElements({ elements: track.elements }) };
}

function stripTextTrack({ track }: { track: TextTrack }): TextTrack {
	return { ...track, elements: stripElements({ elements: track.elements }) };
}

function stripGraphicTrack({ track }: { track: GraphicTrack }): GraphicTrack {
	return { ...track, elements: stripElements({ elements: track.elements }) };
}

function stripAudioTrack({ track }: { track: AudioTrack }): AudioTrack {
	return { ...track, elements: stripElements({ elements: track.elements }) };
}

function stripOverlayTrack({ track }: { track: OverlayTrack }): OverlayTrack {
	switch (track.type) {
		case "video":
			return stripVideoTrack({ track });
		case "text":
			return stripTextTrack({ track });
		case "graphic":
			return stripGraphicTrack({ track });
		case "effect":
			return {
				...track,
				elements: stripElements({ elements: track.elements }),
			};
	}
}

/**
 * The untouched input for preview compare mode: standalone effect clips are
 * dropped and every surviving element has its effect stack emptied. The caller's
 * tracks are never mutated; elements without effects keep their identity.
 */
export function tracksWithoutEffects({
	tracks,
}: {
	tracks: SceneTracks;
}): SceneTracks {
	return {
		main: stripVideoTrack({ track: tracks.main }),
		overlay: tracks.overlay.map((track) => stripOverlayTrack({ track })),
		audio: tracks.audio.map((track) => stripAudioTrack({ track })),
	};
}
