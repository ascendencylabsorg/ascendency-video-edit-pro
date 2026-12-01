"use client";

import { useState } from "react";
import type { EditorCore } from "@/core";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Section, SectionContent, SectionHeader, SectionTitle } from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import type { EditPlan } from "@/editing/operations";
import type { ValidationIssue } from "@/editing/validate";
import { generateUUID } from "@/utils/id";
import { buildProjectContext } from "../context";
import { localDirector } from "../local-director";
import type { PlanProvider } from "../provider";
import { ProtectionEditor } from "./protection-editor";
import { AgentPanel } from "./agent-panel";

type Proposal = {
	plan: EditPlan;
	rationale: string[];
	changes: string[];
	issues: ValidationIssue[];
	status: "ready" | "invalid" | "stale" | "blocked" | "conflict";
};

const PROVIDER: PlanProvider = localDirector;

function safeContext(editor: EditorCore) {
	try {
		return buildProjectContext({ editor });
	} catch {
		return null;
	}
}

export function DirectorView() {
	const editor = useEditor();
	// Subscribing to the tracks and the selection re-renders this panel when either changes; the context is then
	// rebuilt from the live editor, so it can never describe an older revision.
	useEditor((e) => e.scenes.getActiveSceneOrNull()?.tracks);
	useEditor((e) => e.selection.getSnapshot().selectedElements);
	const journal = useEditor((e) => e.project.getActiveOrNull()?.editing?.journal ?? []);
	const context = safeContext(editor);

	const [instruction, setInstruction] = useState("");
	const [proposal, setProposal] = useState<Proposal | null>(null);
	const [notice, setNotice] = useState<{ message: string; suggestions: string[] } | null>(null);
	const [showingProposal, setShowingProposal] = useState(false);
	const [working, setWorking] = useState(false);

	const isStale = proposal !== null && context !== null && proposal.plan.baseRevisionId !== context.revisionId;
	const protectedElements = context?.elements.filter((element) => element.protection) ?? [];
	const singleSelected = context?.selected.length === 1 ? context.selected[0] : null;

	const showProposal = (plan: EditPlan) => {
		const outcome = editor.editing.preview(plan);
		setShowingProposal(outcome.ok);
	};

	const showOriginal = () => {
		editor.editing.discardPreview();
		setShowingProposal(false);
	};

	const propose = async () => {
		if (!context || instruction.trim().length === 0) return;
		setWorking(true);
		setNotice(null);
		showOriginal();
		try {
			const response = await PROVIDER.propose({ instruction, context, requestId: generateUUID() });
			if (response.kind === "unsupported") {
				setProposal(null);
				setNotice({ message: response.message, suggestions: response.suggestions });
				return;
			}
			const outcome = editor.editing.validate(response.plan);
			setProposal({
				plan: response.plan,
				rationale: response.rationale,
				changes: outcome.ok ? outcome.changes : [],
				issues: outcome.ok ? [] : outcome.issues,
				status: outcome.ok ? "ready" : outcome.status,
			});
			if (outcome.ok) showProposal(response.plan);
		} finally {
			setWorking(false);
		}
	};

	const accept = () => {
		if (!proposal) return;
		const outcome = editor.editing.apply({ plan: proposal.plan, actor: { kind: "agent", id: PROVIDER.id } });
		setShowingProposal(false);
		if (outcome.status === "applied") {
			toast.success("Applied. Undo is one step if you change your mind.");
			setProposal(null);
			setInstruction("");
		} else if (outcome.status === "duplicate") {
			toast.message(outcome.message);
			setProposal(null);
		} else {
			setProposal({ ...proposal, status: outcome.status, issues: outcome.issues });
		}
	};

	const discard = () => {
		showOriginal();
		setProposal(null);
	};

	return (
		<PanelView title="Director" contentClassName="px-0 flex flex-col">
			<Section showTopBorder={false}>
				<SectionHeader>
					<SectionTitle>What must stay</SectionTitle>
				</SectionHeader>
				<SectionContent className="flex flex-col gap-3">
					{singleSelected ? (
						<>
							<p className="text-sm">
								Selected: <strong>{singleSelected.name}</strong>
							</p>
							<ProtectionEditor key={`${singleSelected.elementId}:${singleSelected.protectionSummary ?? ""}`} element={singleSelected} />
						</>
					) : (
						<p className="text-muted-foreground text-sm">Select one clip or title on the timeline to protect it.</p>
					)}
					{protectedElements.length > 0 && (
						<ul aria-label="Protected elements" className="border-border flex flex-col gap-1 border-t pt-3 text-sm">
							{protectedElements.map((element) => (
								<li key={element.elementId}>
									<span className="font-medium">{element.name}</span>
									<span className="text-muted-foreground"> · {element.protectionSummary}</span>
								</li>
							))}
						</ul>
					)}
				</SectionContent>
			</Section>

			<Section>
				<SectionHeader>
					<SectionTitle>Ask the director</SectionTitle>
				</SectionHeader>
				<SectionContent className="flex flex-col gap-3">
					<Textarea
						aria-label="Instruction for the director"
						placeholder="Make the selected clips warmer. Keep my title and ending."
						value={instruction}
						onChange={(event) => setInstruction(event.currentTarget.value)}
						className="min-h-20"
					/>
					<p className="text-muted-foreground text-xs">
						{context?.selected.length ? `${context.selected.length} selected · ` : "Nothing selected · "}
						{PROVIDER.label}, runs on {PROVIDER.runsOn}. Nothing changes until you accept.
					</p>
					<Button type="button" onClick={propose} disabled={working || instruction.trim().length === 0 || !context}>
						Propose a change
					</Button>
					{notice && (
						<div role="status" className="bg-accent rounded-md p-3 text-sm">
							<p>{notice.message}</p>
							<ul className="text-muted-foreground mt-2 list-disc pl-4 text-xs">
								{notice.suggestions.map((suggestion) => (
									<li key={suggestion}>{suggestion}</li>
								))}
							</ul>
						</div>
					)}
				</SectionContent>
			</Section>

			{proposal && (
				<Section>
					<SectionHeader>
						<SectionTitle>Proposal</SectionTitle>
					</SectionHeader>
					<SectionContent className="flex flex-col gap-3" aria-live="polite">
						<ul className="flex flex-col gap-1 text-sm">
							{proposal.rationale.map((line) => (
								<li key={line}>{line}</li>
							))}
						</ul>
						{proposal.changes.length > 0 && (
							<div>
								<p className="text-muted-foreground mb-1 text-xs uppercase tracking-wide">Changes</p>
								<ul className="flex flex-col gap-1 text-sm">
									{proposal.changes.map((change) => (
										<li key={change}>{change}</li>
									))}
								</ul>
							</div>
						)}
						{(isStale || proposal.status !== "ready") && (
							<div role="alert" className="bg-destructive/10 border-destructive/20 rounded-md border p-3 text-sm">
								{isStale ? (
									<p>The project changed after this proposal was made. Propose again to see an up-to-date change.</p>
								) : (
									proposal.issues.map((issue) => <p key={issue.message}>{issue.message}</p>)
								)}
							</div>
						)}
						{proposal.status === "ready" && !isStale && (
							<div className="flex flex-col gap-2">
								<Button
									type="button"
									variant="outline"
									aria-pressed={showingProposal}
									onClick={() => (showingProposal ? showOriginal() : showProposal(proposal.plan))}
								>
									{showingProposal ? "Showing the proposal · show original" : "Showing the original · show proposal"}
								</Button>
								<div className="flex gap-2">
									<Button type="button" className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1" onClick={accept}>
										Accept
									</Button>
									<Button type="button" variant="outline" onClick={discard}>
										Discard
									</Button>
								</div>
							</div>
						)}
						{(isStale || proposal.status !== "ready") && (
							<Button type="button" variant="outline" onClick={discard}>
								Dismiss
							</Button>
						)}
					</SectionContent>
				</Section>
			)}

			<AgentPanel />

			{journal.length > 0 && (
				<Section>
					<SectionHeader>
						<SectionTitle>Recent director changes</SectionTitle>
					</SectionHeader>
					<SectionContent>
						<ul className="flex flex-col gap-2 text-sm">
							{[...journal].reverse().slice(0, 5).map((entry) => (
								<li key={entry.idempotencyKey}>
									<span className="font-medium">{entry.purpose}</span>
									<span className="text-muted-foreground block text-xs">{new Date(entry.appliedAt).toLocaleString()}</span>
								</li>
							))}
						</ul>
					</SectionContent>
				</Section>
			)}
		</PanelView>
	);
}
