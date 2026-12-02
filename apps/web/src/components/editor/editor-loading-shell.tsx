"use client";

import Link from "next/link";
import { Loader2 } from "lucide-react";
import { ProductName } from "../brand/wordmark";
import { MadeBy } from "../brand/made-by";
import { HeaderClock } from "../brand/clock";
import { ThemeToggle } from "../theme-toggle";
import { HelpButtons } from "@/onboarding/help-buttons";

/**
 * What the editor shows while its engine (the 3 MB WebAssembly renderer) and the project load: the real header, with
 * the name, "Made by", the clock, help and the theme switch, all working at once, and the wait shown only where the
 * viewer will be. Nothing here may import the engine, directly or through another module.
 */
export function EditorLoadingShell({ message }: { message: string }) {
	return (
		<div className="bg-background flex h-screen w-screen flex-col overflow-hidden">
			<header className="bg-background border-border flex min-h-[3.6rem] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-3 py-1">
				<Link href="/" aria-label="Ascendency Video Edit Pro, home" className="shrink-0">
					<ProductName />
				</Link>
				<nav aria-label="Editor" className="flex shrink-0 items-center gap-1.5">
					<MadeBy className="hidden lg:inline-flex" />
					<HeaderClock />
					<HelpButtons inEditor />
					<ThemeToggle />
				</nav>
			</header>
			<div className="border-border flex justify-center border-b px-3 py-1 lg:hidden">
				<MadeBy />
			</div>
			<div className="flex min-h-0 flex-1 gap-[0.19rem] p-3">
				<div aria-hidden className="panel bg-background hidden w-1/5 rounded-sm border md:block" />
				<div
					role="status"
					aria-live="polite"
					className="panel bg-background flex min-w-0 flex-1 flex-col items-center justify-center gap-3 rounded-sm border"
				>
					<Loader2 aria-hidden className="text-muted-foreground size-7 animate-spin" />
					<p className="text-muted-foreground text-sm">{message}</p>
				</div>
				<div aria-hidden className="panel bg-background hidden w-1/5 rounded-sm border md:block" />
			</div>
		</div>
	);
}
