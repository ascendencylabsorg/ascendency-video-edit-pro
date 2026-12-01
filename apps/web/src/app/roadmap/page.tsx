import type { Metadata } from "next";
import { BasePage } from "@/app/base-page";
import { Separator } from "@/components/ui/separator";
import { SOCIAL_LINKS } from "@/site/social";

export const metadata: Metadata = {
	title: "Roadmap - Ascendency Video Edit Pro",
	description: "Where Ascendency Video Edit Pro is heading, phase by phase.",
};

const PHASES: ReadonlyArray<{ name: string; status: string; items: string[] }> = [
	{
		name: "Phase 1: A working editor, live on the web",
		status: "In progress",
		items: [
			"A multi-track browser editor, built on OpenCut",
			"A security pass with no open known vulnerabilities, enforced in CI",
			"A static, private-by-design site with no server, accounts or tracking",
		],
	},
	{
		name: "Phase 2: The editor your AI can use",
		status: "Next",
		items: [
			"An open, versioned edit decision list as the single source of truth",
			"An MCP server so AI agents can propose and apply edits, with reasons",
			"Transcript-first editing: cut by text and remove filler words and dead air",
			"Automatic quality checks on every render",
		],
	},
	{
		name: "Phase 3: Pro features, on your own machine",
		status: "Later",
		items: [
			"Word-level captions",
			"Background removal and text behind the subject",
			"Face-tracked vertical reframing",
			"Animated graphics, audio clean-up and templates",
		],
	},
];

export default function RoadmapPage() {
	return (
		<BasePage
			title="Roadmap"
			description="We build in the open. Each phase ends with something you can use."
		>
			{PHASES.map((phase) => (
				<section key={phase.name} className="space-y-3">
					<div className="flex flex-wrap items-baseline gap-3">
						<h2 className="text-xl font-semibold">{phase.name}</h2>
						<span className="text-muted-foreground text-sm">{phase.status}</span>
					</div>
					<ul className="text-muted-foreground list-disc space-y-2 pl-5">
						{phase.items.map((item) => (
							<li key={item}>{item}</li>
						))}
					</ul>
				</section>
			))}

			<Separator />

			<p className="text-muted-foreground">
				The detailed roadmap and decision records live on{" "}
				<a
					href={`${SOCIAL_LINKS.github}/blob/main/ROADMAP.md`}
					target="_blank"
					rel="noopener noreferrer"
					className="text-primary hover:underline"
				>
					GitHub
				</a>
				. Ideas and feedback are welcome in{" "}
				<a
					href={SOCIAL_LINKS.discussions}
					target="_blank"
					rel="noopener noreferrer"
					className="text-primary hover:underline"
				>
					Discussions
				</a>
				.
			</p>
		</BasePage>
	);
}
