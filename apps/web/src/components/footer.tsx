import Link from "next/link";
import { Wordmark } from "./brand/wordmark";
import { SOCIAL_LINKS } from "@/site/social";

type FooterLink = {
	label: string;
	href: string;
};

type FooterColumn = {
	heading: string;
	links: FooterLink[];
};

const COLUMNS: FooterColumn[] = [
	{
		heading: "Product",
		links: [
			{ label: "Open the editor", href: "/projects" },
			{ label: "Roadmap", href: "/roadmap" },
			{ label: "Privacy", href: "/privacy" },
			{ label: "Terms of use", href: "/terms" },
		],
	},
	{
		heading: "Project",
		links: [
			{ label: "Source code", href: SOCIAL_LINKS.github },
			{ label: "Discussions", href: SOCIAL_LINKS.discussions },
			{ label: "Changelog", href: `${SOCIAL_LINKS.github}/blob/main/CHANGELOG.md` },
			{ label: "Report a security issue", href: SOCIAL_LINKS.security },
		],
	},
];

function isExternal(href: string): boolean {
	return href.startsWith("http");
}

export function Footer() {
	return (
		<footer className="bg-background border-border border-t">
			<div className="mx-auto w-full max-w-[1320px] px-[clamp(1rem,0.5rem+2.5vw,3rem)] py-16">
				<div className="grid gap-12 md:grid-cols-12">
					<div className="md:col-span-6">
						<Link href="/" className="inline-block">
							<Wordmark />
						</Link>
						<p className="text-ink-2 mt-5 max-w-[38ch] text-base leading-[1.6]">
							A free, open-source video editor that runs in your browser. Your
							media never leaves your device.
						</p>
					</div>

					{COLUMNS.map((column) => (
						<nav key={column.heading} aria-label={column.heading} className="md:col-span-3">
							<h2 className="text-muted-foreground font-mono text-xs tracking-[0.16em] uppercase">
								{column.heading}
							</h2>
							<ul className="mt-4 flex flex-col gap-3">
								{column.links.map((link) => (
									<li key={link.href}>
										<Link
											href={link.href}
											className="text-foreground hover:text-primary text-sm transition-colors"
											target={isExternal(link.href) ? "_blank" : undefined}
											rel={isExternal(link.href) ? "noopener noreferrer" : undefined}
										>
											{link.label}
										</Link>
									</li>
								))}
							</ul>
						</nav>
					))}
				</div>

				<div className="border-border text-muted-foreground mt-16 flex flex-col justify-between gap-3 border-t pt-6 text-sm md:flex-row">
					<span>© 2026 Ascendency Labs and contributors. Licensed under Apache-2.0.</span>
					<span>Built on OpenCut (MIT). Not affiliated with CapCut or the OpenCut team.</span>
				</div>
			</div>
		</footer>
	);
}
