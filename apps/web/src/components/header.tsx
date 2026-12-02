"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { Button } from "./ui/button";
import { ThemeToggle } from "./theme-toggle";
import { Wordmark } from "./brand/wordmark";
import { MadeBy } from "./brand/made-by";
import { HeaderClock } from "./brand/clock";
import { HelpButtons } from "@/onboarding/help-buttons";
import { OnboardingHost } from "@/onboarding/host";
import { SOCIAL_LINKS } from "@/site/social";
import { cn } from "@/utils/ui";

const NAV_LINKS = [
	{ label: "Roadmap", href: "/roadmap" },
	{ label: "Privacy", href: "/privacy" },
] as const;

export function Header() {
	const [isMenuOpen, setIsMenuOpen] = useState(false);

	return (
		<header className="bg-background/85 border-border sticky top-0 z-20 border-b backdrop-blur-md">
			<div className="mx-auto flex h-16 w-full max-w-[1320px] items-center justify-between px-[clamp(1rem,0.5rem+2.5vw,3rem)]">
				<Link
					href="/"
					className="focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none"
				>
					<Wordmark />
				</Link>

				{/* The full bar shows only where it fits its column; Roadmap, Privacy and Source live in the menu and the footer. */}
				<nav aria-label="Main" className="hidden items-center gap-1 xl:flex">
					<MadeBy className="ml-1" />
					<HeaderClock className="mx-1" />
					<HelpButtons inEditor={false} />
					<ThemeToggle className="mx-1" />
					<Button asChild className="bg-primary text-primary-foreground hover:bg-primary/90 ml-1 h-10 px-5">
						<Link href="/projects">
							Open the editor
							<ArrowRight />
						</Link>
					</Button>
					<MenuButton isOpen={isMenuOpen} onToggle={() => setIsMenuOpen((open) => !open)} />
				</nav>

				<div className="flex shrink-0 items-center gap-0.5 xl:hidden">
					<HeaderClock />
					<HelpButtons inEditor={false} />
					<ThemeToggle />
					<MenuButton isOpen={isMenuOpen} onToggle={() => setIsMenuOpen((open) => !open)} />
				</div>
			</div>

			<nav
				id="mobile-menu"
				aria-label="Mobile"
				className={cn(
					"border-border bg-background mx-auto max-w-[1320px] border-t px-6 pb-6",
					isMenuOpen ? "block" : "hidden",
				)}
			>
				<ul className="flex flex-col">
					{NAV_LINKS.map((link) => (
						<li key={link.href} className="border-border border-b">
							<Link
								href={link.href}
								className="font-display block py-4 text-2xl"
								onClick={() => setIsMenuOpen(false)}
							>
								{link.label}
							</Link>
						</li>
					))}
					<li className="border-border border-b">
						<a
							href={SOCIAL_LINKS.github}
							target="_blank"
							rel="noopener noreferrer"
							className="font-display block py-4 text-2xl"
						>
							Source code
						</a>
					</li>
				</ul>
				<Button asChild className="bg-primary text-primary-foreground hover:bg-primary/90 mt-6 h-12 w-full text-base">
					<Link href="/projects">
						Open the editor
						<ArrowRight />
					</Link>
				</Button>
			</nav>
			<div className="border-border flex justify-center border-t px-4 py-1.5 xl:hidden">
				<MadeBy />
			</div>
			<OnboardingHost inEditor={false} />
		</header>
	);
}

function MenuButton({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
	return (
		<Button
			variant="ghost"
			size="icon"
			className="size-11"
			aria-expanded={isOpen}
			aria-controls="mobile-menu"
			aria-label={isOpen ? "Close menu" : "Open menu"}
			onClick={onToggle}
		>
			{isOpen ? <X className="!size-5" /> : <Menu className="!size-5" />}
		</Button>
	);
}
