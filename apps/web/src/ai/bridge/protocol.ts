import { z } from "../../utils/zod";

/**
 * The agent bridge protocol: JSON messages over a WebSocket between the editor tab and a local companion process.
 * The companion exposes the editor to an agent (Claude Code, Codex, any MCP client) as a small set of tools; every
 * edit still goes through the edit gateway, waits for the person to accept, and can never change protection.
 */

export const BRIDGE_DEFAULT_PORT = 47827;
export const BRIDGE_PATH = "/bridge";
export const BRIDGE_PROTOCOL_VERSION = 1;

export const AGENT_TOOLS = ["get_project_context", "list_looks", "validate_edit_plan", "propose_edit_plan", "get_edit_history"] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

export type BrowserToCompanion =
	| { type: "hello"; protocol: number; pairingCode: string; client: string }
	| { type: "response"; id: string; ok: true; result: unknown }
	| { type: "response"; id: string; ok: false; error: string }
	| { type: "bye"; reason: string };

export type CompanionToBrowser =
	| { type: "welcome"; agentName: string; sessionId: string }
	| { type: "rejected"; reason: string }
	| { type: "request"; id: string; tool: AgentTool; args: Record<string, unknown> }
	| { type: "bye"; reason: string };

export function isAgentTool(value: unknown): value is AgentTool {
	return typeof value === "string" && (AGENT_TOOLS as readonly string[]).includes(value);
}

/** Descriptions the agent sees. They state the rules the gateway enforces regardless of what the agent sends. */
export const TOOL_DESCRIPTIONS: Record<AgentTool, string> = {
	get_project_context:
		"Read the open project: its revision, every element (id, track, type, name, timing, current look), which elements the person has selected, and what is protected. Call this first and use its revisionId as the plan's baseRevisionId.",
	list_looks: "List the registered cinematic looks with their keys and descriptions.",
	validate_edit_plan:
		"Dry-run an edit plan against the current project. Returns the exact changes in editorial language, or the issues that prevent it. Changes nothing.",
	propose_edit_plan:
		"Show an edit plan to the person: it is previewed in their viewer with your rationale, and waits until they accept or discard it (up to 10 minutes). Returns their decision and, if accepted, the new revision. Protected elements cannot be changed, and you cannot change what is protected.",
	get_edit_history: "Read the journal of edits applied through the director and agents in this project.",
};

/** Validates every message the editor receives from the companion: a system boundary, so nothing is trusted. */
export const companionMessageSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("welcome"), agentName: z.string().min(1).max(100), sessionId: z.string().min(1).max(100) }),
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
	z.object({ type: z.literal("hello"), protocol: z.number().int(), pairingCode: z.string().regex(/^\d{6}$/), client: z.string().max(200) }).strict(),
	z.object({ type: z.literal("response"), id: z.string().min(1).max(100), ok: z.literal(true), result: z.unknown() }).strict(),
	z.object({ type: z.literal("response"), id: z.string().min(1).max(100), ok: z.literal(false), error: z.string().max(2000) }).strict(),
	z.object({ type: z.literal("bye"), reason: z.string().max(500) }).strict(),
]);

/** A JSON-RPC 2.0 request or notification from the agent over stdio. */
export const mcpRequestSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.union([z.string().max(200), z.number().int()]).optional(),
	method: z.string().min(1).max(200),
	params: z.record(z.string(), z.unknown()).optional(),
});
