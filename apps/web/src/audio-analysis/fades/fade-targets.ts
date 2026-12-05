const ELEMENT_TYPES_WITH_SOUND = ["audio", "video"];

/**
 * Ids of the clips on a track that can carry a fade, in timeline order.
 * Only clips with sound qualify; text, images, stickers, graphics and effects do
 * not. Pure: reads the list, returns a new array, never reorders the input.
 */
export function fadeTargetIds({
	elements,
}: {
	elements: readonly { id: string; type: string; startTime: number }[];
}): string[] {
	return elements
		.filter((element) => ELEMENT_TYPES_WITH_SOUND.includes(element.type))
		.sort((left, right) => left.startTime - right.startTime)
		.map((element) => element.id);
}
