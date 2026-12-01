import type { SceneTracks } from "@/timeline/types";
import { canonicalJson } from "./revision";
import { allTracks } from "./stage";
import { validateProtection } from "./validate";

/**
 * The publication guard. Every change to a scene's tracks, from any route (timeline gestures, property panels, the
 * director, agents, undo of older commands), passes through here before it is published. A change that alters a
 * protected aspect, breaks a protected role, or changes protection itself is refused unless the caller is the explicit
 * human "protect / remove protection" action. A new element may carry protection (a pasted or duplicated copy of a
 * protected element keeps it); what cannot happen is an existing element's protection changing by any other route.
 */
export function protectionViolations({
	before,
	after,
	allowProtectionChange,
}: {
	before: SceneTracks;
	after: SceneTracks;
	allowProtectionChange: boolean;
}): string[] {
	const messages = validateProtection({ before, after }).map((issue) => issue.message);
	if (allowProtectionChange) {
		// The protect / unprotect action itself only touches the protection field; it is checked by its own command.
		return [];
	}
	const beforeProtection = new Map(
		allTracks(before).flatMap((track) => track.elements.map((element) => [element.id, canonicalJson(element.protection ?? null)] as const)),
	);
	for (const track of allTracks(after)) {
		for (const element of track.elements) {
			const previous = beforeProtection.get(element.id);
			const current = canonicalJson(element.protection ?? null);
			if (previous !== undefined && previous !== current) {
				messages.push(`Protection on "${element.name}" can only be changed with Protect or Remove in the Director panel`);
			}
		}
	}
	return [...new Set(messages)];
}
