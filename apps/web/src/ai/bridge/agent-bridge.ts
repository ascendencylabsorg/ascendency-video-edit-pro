import { create } from "zustand";
import type { EditorCore } from "@/core";
import { listLibrary } from "@/media/library";
import { LOOKS, lookKey } from "@/colour/looks";
import { editPlanSchema, type EditPlan } from "@/editing/operations";
import { resolveTextStyle } from "@/editing/text-presets";
import { loadFonts } from "@/fonts/google-fonts";
import { loadTransitionPresets } from "@/transitions/load-presets";
import { buildProjectContext } from "../context";
import { bookmarksForAgent } from "./bookmarks";
import { clipsForAgent } from "./clips";
import { playheadForAgent } from "./playhead";
import { selectionForAgent } from "./selection";
import { timelineSummaryForAgent } from "./timeline-summary";
import { transitionPresetsForAgent } from "./transition-presets";
import { transitionsForAgent } from "./transitions";
import {
	connectionFailureMessage,
	localNetworkPermission,
} from "./connection-help";
import {
	BRIDGE_DEFAULT_PORT,
	BRIDGE_PATH,
	BRIDGE_PROTOCOL_VERSION,
	type AgentTool,
	type BrowserToCompanion,
	type CompanionToBrowser,
	companionMessageSchema,
} from "./protocol";

export type BridgeStatus = "disconnected" | "connecting" | "connected";

export interface AgentProposal {
	/** The gateway's id: Accept commits only this proposal, and only while it is still the current one. */
	proposalId: string;
	requestId: string;
	agentName: string;
	plan: EditPlan;
	rationale: string[];
	changes: string[];
}

interface BridgeState {
	status: BridgeStatus;
	agentName: string | null;
	error: string | null;
	proposal: AgentProposal | null;
}

export const useAgentBridgeStore = create<BridgeState>(() => ({
	status: "disconnected",
	agentName: null,
	error: null,
	proposal: null,
}));

type Decision = (outcome: unknown) => void;

/**
 * The editor's side of the agent bridge. It answers an agent's tool calls from the live project and routes every
 * proposed plan to the person; nothing is applied until they accept. Disconnecting revokes access immediately.
 */
export class AgentBridge {
	private socket: WebSocket | null = null;
	private decide: Decision | null = null;

	constructor(private readonly editor: EditorCore) {}

	connect({
		pairingCode,
		port = BRIDGE_DEFAULT_PORT,
	}: {
		pairingCode: string;
		port?: number;
	}): void {
		this.disconnect({ reason: "reconnecting" });
		useAgentBridgeStore.setState({ status: "connecting", error: null });
		const socket = new WebSocket(`ws://127.0.0.1:${port}${BRIDGE_PATH}`);
		this.socket = socket;
		socket.onopen = () =>
			this.send({
				type: "hello",
				protocol: BRIDGE_PROTOCOL_VERSION,
				pairingCode: pairingCode.replace(/\D/g, ""),
				client: "ascendency-video-edit-pro",
			});
		socket.onmessage = (event) => void this.onMessage(String(event.data));
		socket.onerror = () => {
			void localNetworkPermission().then((permission) => {
				if (this.socket === socket || this.socket === null) {
					useAgentBridgeStore.setState({
						error: connectionFailureMessage({ permission }),
					});
				}
			});
		};
		socket.onclose = () => {
			if (this.socket !== socket) return;
			this.socket = null;
			this.settleProposal({ decision: "revoked" });
			useAgentBridgeStore.setState({ status: "disconnected", agentName: null });
		};
	}

	disconnect({ reason }: { reason: string }): void {
		const socket = this.socket;
		if (!socket) return;
		if (socket.readyState === WebSocket.OPEN)
			this.send({ type: "bye", reason });
		this.socket = null;
		socket.close();
		this.settleProposal({ decision: "revoked" });
		useAgentBridgeStore.setState({
			status: "disconnected",
			agentName: null,
			proposal: null,
		});
	}

	/** Called from the Director panel when the person accepts or discards the agent's proposal. */
	resolveProposal({ accept }: { accept: boolean }): void {
		const proposal = useAgentBridgeStore.getState().proposal;
		if (!proposal) return;
		if (!accept) {
			this.editor.editing.discardProposal({ proposalId: proposal.proposalId });
			this.settleProposal({ decision: "discarded" });
			return;
		}
		const outcome = this.editor.editing.acceptProposal({
			proposalId: proposal.proposalId,
			actor: { kind: "agent", id: `agent:${proposal.agentName}` },
		});
		this.settleProposal({
			decision: outcome.status === "applied" ? "accepted" : "failed",
			outcome,
		});
	}

	private settleProposal(result: unknown): void {
		const decide = this.decide;
		this.decide = null;
		// Whatever the outcome (accepted, discarded, failed, or the agent disconnected), its preview must not outlive it.
		const pending = useAgentBridgeStore.getState().proposal;
		if (pending)
			this.editor.editing.discardProposal({ proposalId: pending.proposalId });
		if (useAgentBridgeStore.getState().proposal)
			useAgentBridgeStore.setState({ proposal: null });
		decide?.(result);
	}

	private send(message: BrowserToCompanion): void {
		this.socket?.send(JSON.stringify(message));
	}

	private async onMessage(raw: string): Promise<void> {
		let message: CompanionToBrowser;
		try {
			const parsed = companionMessageSchema.safeParse(JSON.parse(raw));
			if (!parsed.success) return;
			message = parsed.data;
		} catch {
			return;
		}
		if (message.type === "welcome") {
			useAgentBridgeStore.setState({
				status: "connected",
				agentName: message.agentName,
				error: null,
			});
			return;
		}
		if (message.type === "rejected") {
			useAgentBridgeStore.setState({
				status: "disconnected",
				error: message.reason,
			});
			return;
		}
		if (message.type === "bye") {
			this.disconnect({ reason: message.reason });
			return;
		}
		try {
			const result = await this.run({ tool: message.tool, args: message.args });
			this.send({ type: "response", id: message.id, ok: true, result });
		} catch (error) {
			this.send({
				type: "response",
				id: message.id,
				ok: false,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	private async run({
		tool,
		args,
	}: {
		tool: AgentTool;
		args: Record<string, unknown>;
	}): Promise<unknown> {
		if (tool === "get_project_context")
			return buildProjectContext({ editor: this.editor });
		if (tool === "list_looks")
			return LOOKS.map((look) => ({
				key: lookKey(look),
				id: look.id,
				version: look.version,
				name: look.name,
				description: look.description,
			}));
		if (tool === "list_library") return listLibrary();
		if (tool === "get_edit_history") return this.editor.editing.journal();
		if (tool === "list_bookmarks")
			return bookmarksForAgent({
				bookmarks: this.editor.scenes.getActiveScene().bookmarks,
			});
		if (tool === "get_playhead")
			return playheadForAgent({
				currentTicks: this.editor.playback.getCurrentTime(),
				totalTicks: this.editor.timeline.getTotalDuration(),
			});
		if (tool === "list_clips")
			return clipsForAgent({
				elements: this.editor.scenes.getActiveScene().tracks.main.elements,
			});
		if (tool === "get_selection")
			return selectionForAgent({
				refs: this.editor.selection.getSelectedElements(),
			});
		if (tool === "list_transitions")
			return transitionsForAgent({
				elements: this.editor.scenes.getActiveScene().tracks.main.elements,
			});
		if (tool === "list_transition_presets")
			return transitionPresetsForAgent({ presets: loadTransitionPresets() });
		if (tool === "get_timeline_summary") {
			const scene = this.editor.scenes.getActiveScene();
			return timelineSummaryForAgent({
				totalTicks: this.editor.timeline.getTotalDuration(),
				mainElements: scene.tracks.main.elements,
				bookmarkCount: scene.bookmarks.length,
			});
		}
		// Face avoidance measures the rendered phrase. Load validated caption fonts before
		// the synchronous gateway stages it, so measurements cannot use a temporary face.
		const parsed = editPlanSchema.safeParse(args.plan);
		if (parsed.success) {
			const families = parsed.data.operations.flatMap((operation) =>
				operation.kind === "insert_text" ||
				operation.kind === "insert_caption_line"
					? [resolveTextStyle({ style: operation.style }).fontFamily]
					: operation.kind === "set_params" &&
						  typeof operation.params.fontFamily === "string"
						? [operation.params.fontFamily]
						: [],
			);
			const socket = this.socket;
			await loadFonts({ families: [...new Set(families)] });
			if (this.socket !== socket)
				throw new Error("Agent disconnected while loading caption fonts");
		}
		const socket = this.socket;
		await this.editor.editing.prepareMedia({ plan: args.plan });
		if (this.socket !== socket)
			throw new Error("The agent disconnected while media was being prepared");
		const outcome = this.editor.editing.validate(args.plan);
		const summary = outcome.ok
			? { ok: true, changes: outcome.changes }
			: { ok: false, status: outcome.status, issues: outcome.issues };
		if (tool === "validate_edit_plan" || !outcome.ok) return summary;

		if (useAgentBridgeStore.getState().proposal) {
			return {
				ok: false,
				status: "busy",
				issues: [
					{ message: "The person is still reviewing an earlier proposal" },
				],
			};
		}
		const rationale = Array.isArray(args.rationale)
			? args.rationale
					.filter((line): line is string => typeof line === "string")
					.slice(0, 20)
			: [];
		const shown = this.editor.editing.propose({
			plan: outcome.plan,
			owner: "agent",
		});
		if (!shown.ok)
			return { ok: false, status: shown.status, issues: shown.issues };
		const agentName = useAgentBridgeStore.getState().agentName ?? "agent";
		return new Promise((resolve) => {
			this.decide = resolve;
			useAgentBridgeStore.setState({
				proposal: {
					proposalId: shown.proposalId,
					requestId: outcome.plan.idempotencyKey,
					agentName,
					plan: outcome.plan,
					rationale,
					changes: outcome.changes,
				},
			});
		});
	}
}

let instance: AgentBridge | null = null;

/** One bridge per editor session. */
export function getAgentBridge({
	editor,
}: {
	editor: EditorCore;
}): AgentBridge {
	instance ??= new AgentBridge(editor);
	return instance;
}
