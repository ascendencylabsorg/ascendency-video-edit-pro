"use client";

import { CircleHelp, Compass, Hand } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/ui";
import { useOnboardingStore } from "./store";

/** Always in the header: replay the welcome or the tour, and open What to do. */
export function HelpButtons({ inEditor, compact = false }: { inEditor: boolean; compact?: boolean }) {
	const startTour = useOnboardingStore((state) => state.startTour);
	const openWelcome = useOnboardingStore((state) => state.openWelcome);
	const setHelpOpen = useOnboardingStore((state) => state.setHelpOpen);
	return (
		<div className="flex items-center gap-1" data-tour="help">
			<Button type="button" variant="ghost" size="sm" className={cn("h-8 gap-1.5 px-2", compact && "hidden sm:inline-flex")} onClick={openWelcome} aria-label="Welcome">
				<Hand className="size-4" />
				<span className="hidden xl:inline">Welcome</span>
			</Button>
			{inEditor && (
				<Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2" onClick={startTour} aria-label="Guided tour">
					<Compass className="size-4" />
					<span className="hidden xl:inline">Tour</span>
				</Button>
			)}
			<Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2" onClick={() => setHelpOpen(true)} aria-label="What to do">
				<CircleHelp className="size-4" />
				<span className="hidden lg:inline">What to do</span>
			</Button>
		</div>
	);
}
