import type { EditorCore } from "@/core";
import { AddMediaAssetCommand } from "@/commands/media/add-media-asset";
import type { MediaAsset } from "@/media/types";
import { findLibraryItem } from "@/media/library";
import { prepareLibraryAsset } from "@/media/library-import";
import { fingerprint } from "./revision";
import type { EditPlan } from "./operations";

/** Prepared files stay detached until acceptance. IDs derive from project + pinned library bytes. */
export class PreparedMedia {
	private assets = new Map<string, MediaAsset>();
	private pending = new Map<string, Promise<MediaAsset>>();
	private generation = 0;

	constructor({
		editor, prepareAsset = prepareLibraryAsset,
	}: { editor: EditorCore; prepareAsset?: typeof prepareLibraryAsset }) {
		this.editor = editor;
		this.prepareAsset = prepareAsset;
	}

	private readonly editor: EditorCore;
	private readonly prepareAsset: typeof prepareLibraryAsset;

	async prepare({ plan }: { plan: EditPlan }): Promise<void> {
		const generation = this.generation;
		const ids = new Set(plan.operations.flatMap((operation) =>
			operation.kind === "insert_media" && "library" in operation.source ? [operation.source.library] : []));
		for (const id of ids) {
			const key = `${plan.projectId}:${id}`;
			if (this.assets.has(key)) continue;
			let promise = this.pending.get(key);
			if (!promise) {
				promise = this.load({ id, projectId: plan.projectId });
				this.pending.set(key, promise);
			}
			try {
				const asset = await promise;
				if (generation !== this.generation) {
					this.releaseDetached({ asset });
					throw new Error("The project changed while preparing media; request a fresh plan");
				}
				this.assets.set(key, asset);
			} finally {
				if (this.pending.get(key) === promise) this.pending.delete(key);
			}
		}
	}

	private async load({ id, projectId }: { id: string; projectId: string }): Promise<MediaAsset> {
		const item = findLibraryItem({ id });
		if (!item) throw new Error(`Unknown library item "${id}"`);
		const assetId = `library_${fingerprint(`${projectId}:${id}:${item.sha256}`)}`;
		const existing = this.editor.media.getAssets().find((asset) => asset.id === assetId);
		if (existing) return existing;
		const asset = await this.prepareAsset({ id });
		return { ...asset, id: assetId };
	}

	forPlan({ plan }: { plan: EditPlan }): Map<string, MediaAsset> {
		const result = new Map<string, MediaAsset>();
		for (const operation of plan.operations) {
			if (operation.kind !== "insert_media" || !("library" in operation.source)) continue;
			const asset = this.assets.get(`${plan.projectId}:${operation.source.library}`);
			if (asset) result.set(operation.source.library, asset);
		}
		return result;
	}

	imports({ plan }: { plan: EditPlan }): AddMediaAssetCommand[] {
		const existing = new Set(this.editor.media.getAssets().map((asset) => asset.id));
		return [...this.forPlan({ plan }).values()].filter((asset) => !existing.has(asset.id)).map((asset) =>
			new AddMediaAssetCommand({ projectId: plan.projectId, asset, assetId: asset.id, editor: this.editor }));
	}

	reset(): void {
		this.generation += 1;
		for (const asset of this.assets.values()) this.releaseDetached({ asset });
		this.assets.clear();
		this.pending.clear();
	}

	private releaseDetached({ asset }: { asset: MediaAsset }): void {
		if (this.editor.media.getAssets().some((current) => current.id === asset.id)) return;
		if (asset.url?.startsWith("blob:")) URL.revokeObjectURL(asset.url);
		if (asset.thumbnailUrl?.startsWith("blob:")) URL.revokeObjectURL(asset.thumbnailUrl);
	}
}
