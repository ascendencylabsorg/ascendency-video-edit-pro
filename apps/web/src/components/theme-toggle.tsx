"use client";

import { useTheme } from "next-themes";
import { useIsClient } from "@/utils/use-client-clock";
import { Button } from "./ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { cn } from "@/utils/ui";

/** The three themes. J.A.R.V.I.S. is the default (Chris, 1 Dec 2026); never white by default. */
export const THEMES = [
	{ id: "jarvis", label: "J.A.R.V.I.S.", swatch: ["#02060A", "#5FD6FF"] },
	{ id: "black", label: "Black", swatch: ["#000000", "#F0F0F0"] },
	{ id: "light", label: "Light", swatch: ["#F3F0E9", "#1F2BD8"] },
] as const;

interface ThemeToggleProps {
	className?: string;
}

function Swatch({ colours }: { colours: readonly [string, string] }) {
	return (
		<span aria-hidden className="border-border inline-flex size-4 overflow-hidden rounded-full border">
			<span className="h-full w-1/2" style={{ background: colours[0] }} />
			<span className="h-full w-1/2" style={{ background: colours[1] }} />
		</span>
	);
}

/** Theme switch: J.A.R.V.I.S., Black or Light, remembered on this device. */
export function ThemeToggle({ className }: ThemeToggleProps) {
	const { theme, setTheme } = useTheme();
	const mounted = useIsClient();
	const current = THEMES.find((option) => option.id === theme) ?? THEMES[0];

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" className={cn("h-8 gap-2 px-2 text-xs", className)} data-tour="theme" aria-label={`Colour theme: ${current.label}. Change theme`}>
					<Swatch colours={current.swatch} />
					<span className="hidden lg:inline">{mounted ? current.label : "Theme"}</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="z-100 w-48">
				<DropdownMenuLabel>Colour theme</DropdownMenuLabel>
				<DropdownMenuRadioGroup value={current.id} onValueChange={setTheme}>
					{THEMES.map((option) => (
						<DropdownMenuRadioItem key={option.id} value={option.id} className="gap-2">
							<Swatch colours={option.swatch} />
							{option.label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
