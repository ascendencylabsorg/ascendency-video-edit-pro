import type { EditPlan } from "@/editing/operations";
import type { ProjectContext } from "./context";

/**
 * A planner reads the project context and an instruction, and proposes an edit plan. It never changes the project:
 * the edit gateway validates, previews and applies. Providers differ only in where the reasoning runs.
 */
export interface DirectorRequest {
	instruction: string;
	context: ProjectContext;
	/** Unique per request; becomes the plan's idempotency key so a repeated delivery cannot apply twice. */
	requestId: string;
}

export type DirectorResponse =
	| { kind: "proposal"; plan: EditPlan; rationale: string[] }
	| { kind: "unsupported"; message: string; suggestions: string[] };

export interface PlanProvider {
	id: string;
	label: string;
	/** Where the reasoning runs and what leaves the device; shown to the user. */
	runsOn: "this device" | "your companion" | "a hosted service";
	propose(request: DirectorRequest): Promise<DirectorResponse>;
}
