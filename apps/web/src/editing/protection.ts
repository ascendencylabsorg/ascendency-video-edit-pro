/**
 * Protection records what a person has approved about one timeline element, at the level they mean it.
 * "Keep this ending" can mean the take, the words, the timing, the look or the sound; each is a separate lock.
 * Protection is stored on the element itself, so it moves with the element and is covered by undo, redo, saving
 * and the content-addressed revision automatically.
 */

export const PROTECTION_ASPECTS = ["media", "timing", "words", "visual", "audio"] as const;
export type ProtectionAspect = (typeof PROTECTION_ASPECTS)[number];

/** Narrative roles a protected element keeps in the sequence, independently of its exact frame position. */
export const PROTECTION_ROLES = ["opening", "ending", "title"] as const;
export type ProtectionRole = (typeof PROTECTION_ROLES)[number];

export type ProtectionLocks = Record<ProtectionAspect, boolean>;

export interface ElementProtection {
	role?: ProtectionRole;
	locks: ProtectionLocks;
	note?: string;
	/** Only a person can set protection; agents can read it but never change it. */
	setBy: "human";
	setAt: string;
}

export const ASPECT_LABELS: Record<ProtectionAspect, string> = {
	media: "Source take",
	timing: "Timing",
	words: "Words",
	visual: "Look and styling",
	audio: "Sound",
};

export const ROLE_LABELS: Record<ProtectionRole, string> = {
	opening: "Opening",
	ending: "Ending",
	title: "Title",
};

/** Sensible defaults for each role: what "keep this" most often means. Every lock can still be changed. */
export function defaultLocksForRole(role: ProtectionRole | undefined): ProtectionLocks {
	if (role === "title") return { media: true, timing: true, words: true, visual: true, audio: false };
	if (role === "opening" || role === "ending") {
		return { media: true, timing: true, words: true, visual: true, audio: true };
	}
	return { media: true, timing: true, words: true, visual: true, audio: true };
}

export function hasAnyLock(protection: ElementProtection | undefined): boolean {
	if (!protection) return false;
	return PROTECTION_ASPECTS.some((aspect) => protection.locks[aspect]);
}

export function describeProtection(protection: ElementProtection): string {
	const locked = PROTECTION_ASPECTS.filter((aspect) => protection.locks[aspect]).map((aspect) =>
		ASPECT_LABELS[aspect].toLowerCase(),
	);
	const role = protection.role ? `${ROLE_LABELS[protection.role]}: ` : "";
	return locked.length > 0 ? `${role}${locked.join(", ")} protected` : `${role}nothing locked`;
}
