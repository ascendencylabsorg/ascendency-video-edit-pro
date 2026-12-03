import { describe, expect, test } from "bun:test";
import type { ElementSummary, ProjectContext } from "@/ai/context";
import { chooseLook, proposeLook } from "@/ai/local-director";
import { findElement, LOOK_EFFECT_TYPE } from "@/editing/stage";
import { fakeEditor, protect } from "@/editing/__tests__/fixtures";

function summary(partial: Partial<ElementSummary> & Pick<ElementSummary, "elementId" | "type">): ElementSummary {
	return { trackId: "main", name: partial.elementId, startSeconds: 0, durationSeconds: 4, selected: false, ...partial };
}

function context({ revisionId, selected }: { revisionId: string; selected: string[] }): ProjectContext {
	const elements = [
		summary({ elementId: "a", type: "video", name: "Opening shot" }),
		summary({ elementId: "b", type: "video", name: "Gym floor" }),
		summary({ elementId: "c", type: "video", name: "Closing line", protection: protect("ending") }),
		summary({ elementId: "t", trackId: "text", type: "text", name: "Title", protection: protect("title") }),
	].map((element) => ({ ...element, selected: selected.includes(element.elementId) }));
	return {
		projectId: "project_1",
		revisionId,
		canvasSize: { width: 1080, height: 1920 },
		durationSeconds: 12,
		textTracks: [{ id: "text", name: "Text", hidden: false, elementIds: ["t"] }],
		audioTracks: [], overlayTracks: [], mediaAssets: [], library: [],
		elements,
		selected: elements.filter((element) => element.selected),
		looks: [],
		operations: [],
	};
}

describe("chooseLook", () => {
	test("maps plain words to the intended look", () => {
		expect(chooseLook("make it warmer").look.id).toBe("warm_analogue");
		expect(chooseLook("a cool documentary feel").look.id).toBe("steel_documentary");
		expect(chooseLook("black and white please").look.id).toBe("editorial_mono");
		expect(chooseLook("moody, for the night shots").look.id).toBe("night_pulse");
		expect(chooseLook("tidy up the colour").look.id).toBe("ascendency_signature");
	});
});

describe("proposeLook", () => {
	test("Chris's example: warmer selected clips, title and ending preserved, applied through the gateway", () => {
		const { gateway, state } = fakeEditor();
		const response = proposeLook({
			instruction: "Make these selected clips warmer. Preserve my title and ending. Show me the change.",
			context: context({ revisionId: gateway.currentRevision(), selected: ["a", "b", "c", "t"] }),
			requestId: "req_chris_1",
		});
		expect(response.kind).toBe("proposal");
		if (response.kind !== "proposal") return;
		expect(response.plan.operations.map((op) => "target" in op ? op.target.elementId : undefined)).toEqual(["a", "b"]);
		expect(response.rationale.join(" ")).toContain("Warm Analogue");
		expect(response.rationale.join(" ")).toContain("protected ending");
		expect(response.rationale.join(" ")).toContain("titles keep their own colours");

		const outcome = gateway.apply({ plan: response.plan, actor: { kind: "agent", id: "local-director" } });
		expect(outcome.status).toBe("applied");
		const graded = findElement({ tracks: state.tracks, trackId: "main", elementId: "b" })?.element;
		expect(graded && "effects" in graded ? graded.effects?.[0]?.type : undefined).toBe(LOOK_EFFECT_TYPE);
	});

	test("intensity words change strength; direction words add bounded adjustments", () => {
		const subtle = proposeLook({ instruction: "slightly warmer and brighter", context: context({ revisionId: "rev_0000000000000000", selected: ["a"] }), requestId: "r" });
		expect(subtle.kind === "proposal" && subtle.plan.operations[0].kind === "apply_look" ? subtle.plan.operations[0].parameters : null).toEqual({ strength: 0.45, exposure: 0.25 });
	});

	test("with nothing selected it targets all unprotected footage and says so", () => {
		const response = proposeLook({ instruction: "cinematic and clean", context: context({ revisionId: "rev_0000000000000000", selected: [] }), requestId: "r" });
		expect(response.kind === "proposal" ? response.plan.operations.map((op) => "target" in op ? op.target.elementId : undefined) : []).toEqual(["a", "b"]);
		expect(response.kind === "proposal" ? response.rationale.join(" ") : "").toContain("Nothing is selected");
	});

	test("says plainly when a request is outside what it can do", () => {
		const response = proposeLook({ instruction: "cut the boring middle bit", context: context({ revisionId: "rev_0000000000000000", selected: [] }), requestId: "r" });
		expect(response.kind).toBe("unsupported");
	});
});
