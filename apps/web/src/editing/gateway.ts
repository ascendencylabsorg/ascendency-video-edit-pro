import type { EditorCore } from "@/core";
import type { TEditJournalEntry } from "@/project/types";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { findLook } from "@/colour/looks";
import { editPlanSchema, planHash, type EditOperation, type EditPlan } from "./operations";
import type { ElementProtection } from "./protection";
import { canonicalJson, revisionOf } from "./revision";
import { findElement, StagingError, stagePlan } from "./stage";
import { EditTransactionCommand } from "./transaction";
import { validateOperations, validateProtection, type ValidationIssue } from "./validate";
import { TEXT_PRESETS } from "./text-presets";
import { PreparedMedia } from "./prepared-media";
import type { MediaAsset } from "@/media/types";
import type { prepareLibraryAsset } from "@/media/library-import";

export type Actor = { kind: "human" | "agent"; id: string };

export type ValidationOutcome =
	| { ok: true; plan: EditPlan; hash: string; before: SceneTracks; after: SceneTracks; changes: string[] }
	| { ok: false; status: "invalid" | "stale" | "blocked" | "conflict"; issues: ValidationIssue[] };

export type ApplyOutcome =
	| { status: "applied"; revisionId: string; changes: string[] }
	| { status: "duplicate"; revisionId: string; message: string }
	| { status: "invalid" | "stale" | "blocked" | "conflict"; issues: ValidationIssue[] };

export type ProposeOutcome = (ValidationOutcome & { ok: false }) | (ValidationOutcome & { ok: true; proposalId: string });

/** The one proposal that may currently be shown and accepted, and what it is bound to. */
type MediaBinding = { id: string; file: File; metadata: string };
type ActiveProposal = { id: string; owner: string; projectId: string; sceneId: string; stagedRevisionId: string; media: MediaBinding[] };

function mediaMetadata({ asset }: { asset: MediaAsset }): string {
	return canonicalJson([asset.name, asset.type, asset.duration, asset.width, asset.height, asset.fps, asset.hasAudio]);
}

/** The visible history of applied plans. */
const JOURNAL_LIMIT = 500;
/**
 * Delivery record used for idempotency, kept separately from the visible journal and much longer. Contract: a
 * request key is recognised for its project's most recent 10,000 deliveries.
 */
const DELIVERED_LIMIT = 10_000;

function percent(value: number | undefined): string {
	return value === undefined ? "" : ` at ${Math.round(value * 100)}%`;
}

/** Describes an operation in editorial language, derived only from the operation data. */
export function describeOperation({ operation, element }: { operation: EditOperation; element: TimelineElement | undefined }): string {
	if (operation.kind === "move_range") return `Moved ${operation.startSeconds.toFixed(2)}–${operation.endSeconds.toFixed(2)} s ${operation.toSeconds === 0 ? "to the start" : `to ${operation.toSeconds.toFixed(2)} s (original timeline)`}`;
	if (operation.kind === "cut_range") return `Cut ${operation.startSeconds.toFixed(2)}–${operation.endSeconds.toFixed(2)} s (${(operation.endSeconds - operation.startSeconds).toFixed(2)} s), audio crossfade ${operation.audioCrossfadeSeconds ?? 0.03} s`;
	if (operation.kind === "insert_media") return `Insert ${"library" in operation.source ? operation.source.library : operation.source.assetId} at ${operation.startSeconds.toFixed(2)} s${operation.volumeDb === undefined ? "" : `, ${operation.volumeDb} dB`}${operation.fadeInSeconds ? `, fade in ${operation.fadeInSeconds} s` : ""}${operation.fadeOutSeconds ? `, fade out ${operation.fadeOutSeconds} s` : ""}`;
	if (operation.kind === "insert_text") return `Caption '${operation.content}' at ${operation.startSeconds.toFixed(1)} s`;
	if (operation.kind === "insert_caption_line") {
		const mode = operation.highlight?.mode ?? ("preset" in operation.style ? TEXT_PRESETS[operation.style.preset].highlightMode : "fill");
		return `Word-by-word caption '${operation.words.map((word) => word.text).join(" ")}' from ${operation.words[0].startSeconds.toFixed(2)}–${operation.words.at(-1)!.endSeconds.toFixed(2)} s (${mode} highlight)`;
	}
	if (operation.kind === "punch_in") return `Punch-in ${operation.scale.toFixed(2)}× at ${operation.startSeconds.toFixed(1)} s`;
	const name = element ? `"${element.name}"` : operation.target.elementId;
	if (operation.kind === "duck_music") return `Duck ${name} by ${operation.reductionDb} dB under ${operation.speechSpans.length} speech spans`;
	if (operation.kind === "set_background") {
		return `Separate the background on ${name} (blur ${Math.round(operation.blur * 100)}%, dim ${Math.round(operation.dim * 100)}%, desaturate ${Math.round(operation.desaturate * 100)}%, subject exposure ${operation.subjectExposure.toFixed(2)}, contrast ${operation.subjectContrast.toFixed(2)})`;
	}
	if (operation.kind === "apply_look") {
		const look = findLook({ id: operation.look.id, version: operation.look.version });
		const extras = Object.entries(operation.parameters)
			.filter(([key, value]) => key !== "strength" && typeof value === "number" && value !== 0)
			.map(([key, value]) => `${key} ${value > 0 ? "+" : ""}${Number(value).toFixed(2)}`);
		return `Apply ${look?.name ?? operation.look.id}${percent(operation.parameters.strength)} to ${name}${extras.length ? ` (${extras.join(", ")})` : ""}`;
	}
	if (operation.kind === "remove_look") return `Remove the look from ${name}`;
	return `Change ${Object.keys(operation.params).join(", ")} on ${name}`;
}

/**
 * The edit gateway. Human controls and agents change a project through the same validated path: parse, check the
 * base revision, check the operations, stage the whole plan on detached data, enforce protection on the staged
 * outcome, then publish once as one undoable history entry and record it in the project's journal.
 */
export class EditGateway {
	private proposal: ActiveProposal | null = null;
	private proposalCounter = 0;
	private readonly pendingPlans = new Map<string, EditPlan>();
	private readonly preparedMedia: PreparedMedia;

	private readonly editor: EditorCore;

	constructor({ editor, prepareAsset }: { editor: EditorCore; prepareAsset?: typeof prepareLibraryAsset }) {
		this.editor = editor;
		this.preparedMedia = new PreparedMedia({ editor, prepareAsset });
	}

	/** Fetch and decode known library files without changing project media or undo history. */
	async prepareMedia({ plan: input }: { plan: unknown }): Promise<void> {
		const parsed = editPlanSchema.safeParse(input);
		if (!parsed.success || parsed.data.projectId !== this.projectId() || parsed.data.baseRevisionId !== this.currentRevision()) return;
		await this.preparedMedia.prepare({ plan: parsed.data });
	}

	/** Only the visible proposal may supply detached media to preview; export uses committed assets. */
	previewMediaAssets(): MediaAsset[] {
		const assets = this.editor.media.getAssets();
		const visible = this.editor.timeline.shownProposalId();
		const plan = visible ? this.pendingPlans.get(visible) : undefined;
		if (!plan) return assets;
		const ids = new Set(assets.map((asset) => asset.id));
		return [...assets, ...[...this.preparedMedia.forPlan({ plan }).values()].filter((asset) => !ids.has(asset.id))];
	}

	private activeSceneIdOrNull(): string | null {
		return this.editor.scenes.getActiveSceneOrNull()?.id ?? null;
	}

	/** A publisher bound to one scene, so undo and redo always write to the scene the edit was made in. */
	private publisherFor({ sceneId, allowProtectionChange = false }: { sceneId: string; allowProtectionChange?: boolean }) {
		return (tracks: SceneTracks): void => {
			if (this.editor.scenes.getActiveSceneOrNull()?.id === sceneId) {
				if (allowProtectionChange) this.editor.timeline.updateTracksChangingProtection(tracks);
				else this.editor.timeline.updateTracks(tracks);
			} else {
				this.editor.scenes.updateSceneTracks({ tracks, sceneId, allowProtectionChange });
			}
		};
	}

	private activeSceneId(): string {
		const scene = this.editor.scenes.getActiveSceneOrNull();
		if (!scene) throw new Error("No active scene");
		return scene.id;
	}

	private tracks(): SceneTracks {
		const scene = this.editor.scenes.getActiveSceneOrNull();
		if (!scene) throw new Error("No active scene");
		return scene.tracks;
	}

	currentRevision(): string {
		return revisionOf({ tracks: this.tracks() });
	}

	projectId(): string {
		return this.editor.project.getActive().metadata.id;
	}

	journal(): readonly TEditJournalEntry[] {
		return this.editor.project.getActiveOrNull()?.editing?.journal ?? [];
	}

	validate(input: unknown): ValidationOutcome {
		const parsed = editPlanSchema.safeParse(input);
		if (!parsed.success) {
			return {
				ok: false,
				status: "invalid",
				issues: parsed.error.issues.map((issue) => ({ code: "invalid_param" as const, message: `${issue.path.join(".")}: ${issue.message}` })),
			};
		}
		const plan = parsed.data;
		if (plan.projectId !== this.projectId()) {
			return { ok: false, status: "conflict", issues: [{ code: "unknown_target", message: "The plan is for a different project" }] };
		}
		const before = this.tracks();
		if (plan.baseRevisionId !== revisionOf({ tracks: before })) {
			return {
				ok: false,
				status: "stale",
				issues: [{ code: "stale_revision", message: "The project has changed since this plan was made; ask for a fresh proposal" }],
			};
		}
		const media = { mediaAssets: this.editor.media.getAssets(), libraryAssets: this.preparedMedia.forPlan({ plan }) };
		const operationIssues = validateOperations({ tracks: before, operations: plan.operations, ...media });
		if (operationIssues.length > 0) return { ok: false, status: "invalid", issues: operationIssues };

		let after: SceneTracks;
		try {
			after = stagePlan({ tracks: before, operations: plan.operations, canvas: this.editor.project.getActive().settings.canvasSize, ...media });
		} catch (error) {
			if (!(error instanceof StagingError)) throw error;
			return { ok: false, status: "invalid", issues: [{ code: "unsupported_target", message: error.message, operationIndex: error.operationIndex }] };
		}
		const protectionIssues = validateProtection({ before, after, protectCutTiming: plan.operations.some((operation) => operation.kind === "cut_range" || operation.kind === "move_range") });
		if (protectionIssues.length > 0) return { ok: false, status: "blocked", issues: protectionIssues };

		const changes = plan.operations.map((operation) =>
			describeOperation({ operation, element: "target" in operation ? findElement({ tracks: before, ...operation.target })?.element : undefined }),
		);
		return { ok: true, plan, hash: planHash(plan), before, after, changes };
	}

	/**
	 * Makes `input` THE proposal and shows its staged result in the viewer through the shared renderer, without changing
	 * the project. There is only ever one proposal: a new one (from the director or an agent) replaces the previous one,
	 * which can then no longer be accepted.
	 */
	propose({ plan: input, owner }: { plan: unknown; owner: string }): ProposeOutcome {
		const outcome = this.validate(input);
		if (!outcome.ok) return outcome;
		this.proposalCounter += 1;
		const proposal: ActiveProposal = {
			id: `proposal_${this.proposalCounter}`,
			owner,
			projectId: this.projectId(),
			sceneId: this.activeSceneId(),
			stagedRevisionId: revisionOf({ tracks: outcome.after }),
			media: outcome.plan.operations.flatMap((operation) => {
				if (operation.kind !== "insert_media" || !("assetId" in operation.source)) return [];
				const id = operation.source.assetId;
				const asset = this.editor.media.getAssets().find((candidate) => candidate.id === id);
				return asset ? [{ id, file: asset.file, metadata: mediaMetadata({ asset }) }] : [];
			}),
		};
		this.proposal = proposal;
		this.pendingPlans.clear();
		this.pendingPlans.set(proposal.id, outcome.plan);
		this.editor.timeline.showProposal({ id: proposal.id, sceneId: proposal.sceneId, tracks: outcome.after });
		return { ...outcome, proposalId: proposal.id };
	}

	/** The A/B toggle: shows the proposal or the original. Only the current proposal, in its own scene, can be shown. */
	showProposal({ proposalId, visible }: { proposalId: string; visible: boolean }): boolean {
		if (!this.isCurrent(proposalId)) return false;
		if (!visible) {
			this.editor.timeline.clearProposal();
			return true;
		}
		const project = this.editor.project.getActive();
		const plan = this.pendingPlans.get(proposalId);
		const outcome = plan ? this.validate(plan) : null;
		if (!outcome?.ok || !project) return false;
		this.editor.timeline.showProposal({ id: proposalId, sceneId: this.activeSceneId(), tracks: outcome.after });
		return true;
	}

	discardProposal({ proposalId }: { proposalId: string }): void {
		if (this.proposal?.id !== proposalId) return;
		this.proposal = null;
		this.pendingPlans.delete(proposalId);
		this.editor.timeline.clearProposal();
	}

	/** Forgets every proposal (project load or reload): none made before can be shown or accepted afterwards. */
	resetProposals(): void {
		this.proposal = null;
		this.pendingPlans.clear();
		this.preparedMedia.reset();
		this.editor.timeline.clearProposal();
	}

	/** Which proposal is current, and whose, so each panel can tell when its proposal has been replaced. */
	currentProposal(): { id: string; owner: string } | null {
		return this.proposal ? { id: this.proposal.id, owner: this.proposal.owner } : null;
	}

	/**
	 * Commits exactly the change that was previewed. Refused as stale if the proposal was replaced, the person moved to
	 * another scene or project, or the project changed so that the same plan would now produce a different result.
	 */
	acceptProposal({ proposalId, actor }: { proposalId: string; actor: Actor }): ApplyOutcome {
		const proposal = this.proposal;
		const plan = this.pendingPlans.get(proposalId);
		if (!proposal || proposal.id !== proposalId || !plan) {
			return { status: "stale", issues: [{ code: "stale_revision", message: "This proposal was replaced by a newer one; nothing was applied" }] };
		}
		if (!this.isCurrent(proposalId)) {
			return { status: "stale", issues: [{ code: "stale_revision", message: "This proposal was made for another scene or project; nothing was applied" }] };
		}
		if (!this.sourcesCurrent({ proposal })) {
			return { status: "stale", issues: [{ code: "stale_revision", message: "Source media changed since this was previewed; request a fresh proposal" }] };
		}
		const outcome = this.validate(plan);
		if (outcome.ok && revisionOf({ tracks: outcome.after }) !== proposal.stagedRevisionId) {
			return { status: "stale", issues: [{ code: "stale_revision", message: "The project changed since this was previewed; nothing was applied" }] };
		}
		const applied = this.apply({ plan, actor });
		if (applied.status === "applied" || applied.status === "duplicate") this.discardProposal({ proposalId });
		return applied;
	}

	private isCurrent(proposalId: string): boolean {
		const proposal = this.proposal;
		return proposal !== null && proposal.id === proposalId && proposal.projectId === this.projectId() && proposal.sceneId === this.activeSceneIdOrNull();
	}

	private sourcesCurrent({ proposal }: { proposal: ActiveProposal }): boolean {
		return proposal.media.every((binding) => {
			const asset = this.editor.media.getAssets().find((candidate) => candidate.id === binding.id);
			return asset?.file === binding.file && mediaMetadata({ asset }) === binding.metadata;
		});
	}

	apply({ plan: input, actor }: { plan: unknown; actor: Actor }): ApplyOutcome {
		const parsed = editPlanSchema.safeParse(input);
		if (parsed.success) {
			const deliveredHash = this.delivered()[parsed.data.idempotencyKey];
			if (deliveredHash !== undefined) {
				if (deliveredHash === planHash(parsed.data)) {
					const previous = this.journal().find((entry) => entry.idempotencyKey === parsed.data.idempotencyKey);
					return { status: "duplicate", revisionId: previous?.resultRevisionId ?? this.currentRevision(), message: "This plan was already applied; nothing was changed" };
				}
				return { status: "conflict", issues: [{ code: "unknown_target", message: "This request key was already used for a different plan" }] };
			}
		}
		const outcome = this.validate(input);
		if (!outcome.ok) return { status: outcome.status, issues: outcome.issues };

		this.editor.timeline.clearProposal();
		const command = new EditTransactionCommand({
			before: outcome.before,
			after: outcome.after,
			label: outcome.plan.purpose,
			imports: this.preparedMedia.imports({ plan: outcome.plan }),
			publish: this.publisherFor({ sceneId: this.activeSceneId() }),
		});
		this.editor.command.execute({ command });
		const resultRevisionId = this.currentRevision();
		if (resultRevisionId !== revisionOf({ tracks: outcome.after })) {
			return { status: "blocked", issues: [{ code: "protection_violation", message: "The change was refused when it was published; nothing was applied" }] };
		}
		this.recordJournal({
			idempotencyKey: outcome.plan.idempotencyKey,
			planHash: outcome.hash,
			baseRevisionId: outcome.plan.baseRevisionId,
			resultRevisionId,
			appliedAt: new Date().toISOString(),
			actor,
			purpose: outcome.plan.purpose,
			summary: outcome.changes,
		});
		return { status: "applied", revisionId: resultRevisionId, changes: outcome.changes };
	}

	/** Protection is a human decision: agents can read it but this is the only way to change it. */
	setProtection({
		target,
		protection,
		actor,
	}: {
		target: { trackId: string; elementId: string };
		protection: ElementProtection | null;
		actor: Actor;
	}): void {
		if (actor.kind !== "human") throw new Error("Only a person can change what is protected");
		const before = this.tracks();
		const located = findElement({ tracks: before, ...target });
		if (!located) throw new Error("That element no longer exists");
		const { protection: _previous, ...rest } = located.element;
		const element = (protection ? { ...rest, protection } : rest) as TimelineElement;
		const swap = <T extends { id: string; elements: TimelineElement[] }>(track: T): T =>
			track.id === target.trackId ? { ...track, elements: track.elements.map((e) => (e.id === element.id ? element : e)) } : track;
		const after: SceneTracks = { main: swap(before.main), overlay: before.overlay.map(swap), audio: before.audio.map(swap) };
		const label = protection ? `Protect "${element.name}"` : `Remove protection from "${element.name}"`;
		const command = new EditTransactionCommand({
			before,
			after,
			label,
			publish: this.publisherFor({ sceneId: this.activeSceneId(), allowProtectionChange: true }),
		});
		this.editor.command.execute({ command });
	}

	private delivered(): Record<string, string> {
		return this.editor.project.getActiveOrNull()?.editing?.delivered ?? {};
	}

	private recordJournal(entry: TEditJournalEntry): void {
		const project = this.editor.project.getActive();
		const journal = [...(project.editing?.journal ?? []), entry].slice(-JOURNAL_LIMIT);
		const deliveredEntries = Object.entries({ ...this.delivered(), [entry.idempotencyKey]: entry.planHash }).slice(-DELIVERED_LIMIT);
		const delivered = Object.fromEntries(deliveredEntries);
		this.editor.project.setActiveProject({ project: { ...project, editing: { ...project.editing, journal, delivered } } });
		this.editor.save.markDirty({ force: true });
	}
}
