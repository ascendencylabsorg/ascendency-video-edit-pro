"use client";

import Link from "next/link";
import { Wordmark } from "./wordmark";
import { MadeBy } from "./made-by";
import { HeaderClock } from "./clock";
import { ThemeToggle } from "../theme-toggle";
import { HelpButtons } from "@/onboarding/help-buttons";
import { OnboardingHost } from "@/onboarding/host";
import { cn } from "@/utils/ui";

/**
 * The V1 brand bar for screens outside the editor: our name and mark, "Free · Made by Ascendency Labs", the clock, the
 * theme switch, and Welcome / What to do, all reachable at every width (on a phone the badge and help take a second row).
 */
export function BrandBar({ className }: { className?: string }) {
	return (
		<div className={cn("border-border flex flex-col gap-2 border-b py-2", className)}>
			<div className="flex items-center justify-between gap-3">
				<Link href="/" aria-label="Ascendency Video Edit Pro, home" className="shrink-0">
					<Wordmark />
				</Link>
				<nav aria-label="Brand and help" className="flex items-center gap-1.5">
					<MadeBy className="hidden lg:inline-flex" />
					<HeaderClock />
					<div className="hidden sm:flex">
						<HelpButtons inEditor={false} />
					</div>
					<ThemeToggle />
				</nav>
			</div>
			<div className="flex items-center justify-between gap-2 lg:hidden">
				<MadeBy />
				<div className="flex sm:hidden">
					<HelpButtons inEditor={false} />
				</div>
			</div>
			<OnboardingHost inEditor={false} />
		</div>
	);
}
