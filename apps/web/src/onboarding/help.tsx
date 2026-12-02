"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MAKER } from "@/site/brand";
import { SOCIAL_LINKS } from "@/site/social";
import script from "./script.json";
import { NarrationControls } from "./narration-controls";
import { useNarration } from "./narration";
import { SpokenText } from "./spoken-text";
import { useOnboardingStore } from "./store";

const STEP_MARKERS = ["One:", "Two:", "Three:", "Four:", "Five:", "Six:"];

/** "What to do": the six steps from footage to a finished video, read aloud on request; one click from every screen. */
export function HelpPanel({ onTakeTour }: { onTakeTour: () => void }) {
	const isOpen = useOnboardingStore((state) => state.helpOpen);
	const setHelpOpen = useOnboardingStore((state) => state.setHelpOpen);
	const narration = useNarration({ id: script.help.id });
	const text = script.help.body;
	const breaks = STEP_MARKERS.map((marker) => text.indexOf(marker)).filter((offset) => offset > 0);

	const close = () => {
		narration.stop();
		setHelpOpen(false);
	};

	return (
		<Dialog open={isOpen} onOpenChange={(open) => (open ? setHelpOpen(true) : close())}>
			<DialogContent className="sm:max-w-[36rem]">
				<div className="space-y-4 p-6">
					<div>
						<p className="text-primary font-mono text-[0.68rem] tracking-[0.3em] uppercase">Ascendency Video Edit Pro</p>
						<DialogTitle className="font-display text-[1.7rem] tracking-tight">{script.help.title}</DialogTitle>
					</div>
					<DialogDescription asChild>
						<div className="text-foreground/90 text-[0.98rem]">
							<SpokenText text={text} words={narration.words} wordIndex={narration.wordIndex} onSeek={narration.seekToWord} breakBefore={breaks} />
						</div>
					</DialogDescription>
					<NarrationControls status={narration.status} onPlay={() => void narration.play()} onPause={narration.pause} />
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							onClick={() => {
								narration.stop();
								setHelpOpen(false);
								onTakeTour();
							}}
						>
							Take the guided tour
						</Button>
						<Button type="button" variant="outline" asChild>
							<a href={SOCIAL_LINKS.issues} target="_blank" rel="noopener noreferrer">
								Report a problem
							</a>
						</Button>
					</div>
					<p className="text-muted-foreground border-border border-t pt-3 text-xs">
						{MAKER.product} is free and open-source, made by{" "}
						<a href={MAKER.url} target="_blank" rel="noopener noreferrer" className="text-foreground font-semibold hover:underline">
							{MAKER.name}
						</a>
						. Your footage stays on your computer. Also from {MAKER.name}: {MAKER.otherProducts.join(", ")}.
					</p>
				</div>
			</DialogContent>
		</Dialog>
	);
}
