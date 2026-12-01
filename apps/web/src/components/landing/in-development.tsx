import Link from "next/link";
import { ArrowRight } from "lucide-react";

const NEXT_UP = [
	{
		title: "An editor your AI can drive",
		body: "Each edit becomes one open, versioned file. An agent such as Claude can make a rough cut and explain it; you finish it by hand on the same timeline.",
	},
	{
		title: "Cut by editing the transcript",
		body: "Delete a sentence in the transcript and the matching video goes with it. Filler words, long pauses and repeated takes can be found for you.",
	},
	{
		title: "Read aloud",
		body: "Type or paste a script and turn it into a voiceover clip on the timeline, generated on your device.",
	},
] as const;

export function InDevelopment() {
	return (
		<section aria-labelledby="next-heading" className="bg-card border-border border-y">
			<div className="mx-auto w-full max-w-[1320px] px-[clamp(1rem,0.5rem+2.5vw,3rem)] py-[clamp(4rem,3rem+5vw,9rem)]">
				<div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
					<div>
						<p className="text-muted-foreground font-mono text-xs tracking-[0.16em] uppercase">
							In development
						</p>
						<h2
							id="next-heading"
							className="font-display mt-4 text-[clamp(2rem,1.5rem+2.2vw,3rem)] leading-[1.08] tracking-tight"
						>
							Where it goes next.
						</h2>
					</div>
					<Link
						href="/roadmap"
						className="text-primary inline-flex items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"
					>
						See the full roadmap
						<ArrowRight className="size-4" />
					</Link>
				</div>

				<ul className="mt-12 grid gap-px overflow-hidden rounded-[14px] border border-border bg-border md:grid-cols-3">
					{NEXT_UP.map((item) => (
						<li key={item.title} className="bg-card flex flex-col gap-4 p-8">
							<span className="border-line-strong text-ink-2 w-fit rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] tracking-[0.08em] uppercase">
								Not available yet
							</span>
							<h3 className="font-display text-[1.625rem] leading-tight">
								{item.title}
							</h3>
							<p className="text-ink-2 text-base leading-[1.6]">{item.body}</p>
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}
