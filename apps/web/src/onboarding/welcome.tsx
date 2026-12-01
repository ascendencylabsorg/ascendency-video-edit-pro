"use client";

import { useEffect } from "react";
import { BrandMark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MAKER } from "@/site/brand";
import script from "./script.json";
import { NarrationControls } from "./narration-controls";
import { useNarration } from "./narration";
import { SpokenText } from "./spoken-text";
import { useOnboardingStore } from "./store";

/**
 * The welcome: on the first visit (remembered per device) and from the header at any time. It names the product and
 * who made it, says what it does, reads itself aloud, and offers the tour.
 */
export function Welcome({ onShowMeHow }: { onShowMeHow: () => void }) {
	const isOpen = useOnboardingStore((state) => state.welcomeOpen);
	const openWelcome = useOnboardingStore((state) => state.openWelcome);
	const closeWelcome = useOnboardingStore((state) => state.closeWelcome);
	const narration = useNarration({ id: script.welcome.id });

	// Decide only once the remembered choice has loaded: during the first render the store still holds its defaults.
	useEffect(() => {
		const decide = () => {
			const state = useOnboardingStore.getState();
			if (!state.welcomeSeen) state.openWelcome();
		};
		if (useOnboardingStore.persist.hasHydrated()) {
			decide();
			return;
		}
		return useOnboardingStore.persist.onFinishHydration(decide);
	}, []);

	const close = () => {
		narration.stop();
		closeWelcome();
	};

	return (
		<Dialog open={isOpen} onOpenChange={(open) => (open ? openWelcome() : close())}>
			<DialogContent className="sm:max-w-[34rem]" data-tour-dialog="welcome">
				<div className="space-y-5 p-6">
					<div className="flex items-center gap-3">
						<BrandMark className="text-primary size-11" />
						<div className="leading-none">
							<p className="text-primary font-mono text-[0.68rem] tracking-[0.3em] uppercase">Ascendency</p>
							<DialogTitle className="font-display text-[1.9rem] leading-tight tracking-tight">Video Edit Pro</DialogTitle>
						</div>
					</div>
					<p className="text-ink-2 text-xs tracking-wide">
						<span className="text-constructive font-semibold">Free</span> · open-source · made by{" "}
						<a href={MAKER.url} target="_blank" rel="noopener noreferrer" className="text-foreground font-semibold underline-offset-4 hover:underline">
							{MAKER.name}
						</a>
					</p>
					<p className="text-muted-foreground -mt-3 text-xs">Also from {MAKER.name}: {MAKER.otherProducts.join(", ")}.</p>
					<DialogDescription asChild>
						<div className="text-foreground/90 text-[1.02rem]">
							<SpokenText text={script.welcome.body} words={narration.words} wordIndex={narration.wordIndex} onSeek={narration.seekToWord} />
						</div>
					</DialogDescription>
					<NarrationControls status={narration.status} onPlay={() => void narration.play()} onPause={narration.pause} />
					<div className="flex flex-wrap gap-2 pt-1">
						<Button
							type="button"
							className="flex-1"
							onClick={() => {
								narration.stop();
								onShowMeHow();
							}}
						>
							Show me how
						</Button>
						<Button type="button" variant="outline" className="flex-1" onClick={close}>
							Start editing
						</Button>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
