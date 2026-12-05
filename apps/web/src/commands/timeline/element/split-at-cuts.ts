import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import { isRetimableElement, type SceneTracks } from "@/timeline";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { SplitElementsCommand } from "./split-elements";

interface Piece {
	trackId: string;
	elementId: string;
}

/**
 * Splits one clip at every scene cut reported by scene detection (order F1).
 *
 * The cut times are SOURCE seconds; they are mapped onto the timeline through
 * the clip's geometry (`trimStart` and retime) and snapped to the project's
 * frame grid, exactly like `planSilenceRemoval` does for silences. Cuts that
 * land outside the clip, on its very start/end, or less than a frame away from
 * an end are dropped, so every split produces two playable pieces.
 *
 * Each split is delegated to `SplitElementsCommand`, feeding it the right-hand
 * piece left by the previous split, so the whole run is undone by restoring the
 * tracks saved before the first edit (same shape as `RemoveSilencesCommand`).
 */
export class SplitAtCutsCommand extends Command {
	private savedState: SceneTracks | null = null;
	private pieceIds: string[] = [];
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly cutSeconds: number[];
	private readonly fps: { numerator: number; denominator: number };

	constructor({
		trackId,
		elementId,
		cutSeconds,
		fps,
	}: {
		trackId: string;
		elementId: string;
		cutSeconds: number[];
		fps: { numerator: number; denominator: number };
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.cutSeconds = cutSeconds;
		this.fps = fps;
	}

	/** Element ids of the pieces in timeline order; the first is the original id. */
	getPieceIds(): string[] {
		return [...this.pieceIds];
	}

	execute(): CommandResult | undefined {
		this.pieceIds = [];

		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const track = findTrackInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
		});
		const element = track?.elements.find(
			(candidate) => candidate.id === this.elementId,
		);
		if (!track || !element) {
			return undefined;
		}

		const clipStart = element.startTime;
		const clipEnd = element.startTime + element.duration;
		const trimStart = element.trimStart;
		const rate = isRetimableElement(element)
			? (element.retime?.rate ?? 1)
			: 1;

		const frameTicks =
			(TICKS_PER_SECOND * this.fps.denominator) / this.fps.numerator;
		// Source seconds -> timeline ticks -> nearest frame -> back to ticks.
		// The outer round keeps ticks integral when a frame is fractional (NTSC).
		const toTick = (seconds: number) => {
			const raw =
				clipStart + (seconds * TICKS_PER_SECOND - trimStart) / rate;
			return Math.round(Math.round(raw / frameTicks) * frameTicks);
		};

		// Cuts at the ends, outside the clip, or closer than one frame to an end
		// would leave an empty piece, so they are dropped. Duplicates from
		// snapping collapse to one boundary.
		const ticks: number[] = [
			...new Set(
				// Copy: the caller's plan is read-only to us.
				this.cutSeconds
					.map((seconds) => toTick(seconds))
					.filter(
						(tick) =>
							tick - clipStart >= frameTicks &&
							clipEnd - tick >= frameTicks,
					),
			),
		].sort((left, right) => left - right);

		const pieces: Piece[] = [];
		let current: Piece = { trackId: this.trackId, elementId: this.elementId };

		for (const tick of ticks) {
			const split = new SplitElementsCommand({
				elements: [current],
				splitTime: mediaTime({ ticks: tick }),
			});
			split.execute();

			const right = split.getRightSideElements()[0];
			if (!right) break;

			pieces.push(current);
			current = right;
		}
		pieces.push(current);

		this.pieceIds = pieces.map((piece) => piece.elementId);

		return undefined;
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}
}
