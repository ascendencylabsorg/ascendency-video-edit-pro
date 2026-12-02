"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import { BrandBar } from "@/components/brand/brand-bar";

/**
 * The projects route is a light shell: the brand bar (name, clock, welcome, help, theme) works at once, and the list,
 * which needs the 3 MB WebAssembly engine, loads separately. Nothing this file imports statically may reach
 * `opencut-wasm`.
 */
const ProjectsView = dynamic(() => import("./projects-view").then((module) => module.ProjectsView), {
	ssr: false,
	loading: () => (
		<div role="status" aria-live="polite" className="text-muted-foreground flex items-center justify-center gap-3 py-24 text-sm">
			<Loader2 aria-hidden className="size-5 animate-spin" />
			Loading your projects…
		</div>
	),
});

export default function ProjectsPage() {
	return (
		<div className="bg-background min-h-screen">
			<div className="bg-background sticky top-0 z-20 px-8">
				<BrandBar className="-mx-8 px-8" />
			</div>
			<ProjectsView />
		</div>
	);
}
