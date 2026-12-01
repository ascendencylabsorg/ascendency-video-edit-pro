import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GithubIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "../ui/button";
import { SOCIAL_LINKS } from "@/site/social";
import { ProductFrame } from "./product-frame";

export function Hero() {
	return (
		<section aria-labelledby="hero-heading" className="relative overflow-hidden">
			<div className="mx-auto w-full max-w-[1320px] px-[clamp(1rem,0.5rem+2.5vw,3rem)] pt-[clamp(3rem,2rem+5vw,7rem)]">
				<p className="text-muted-foreground font-mono text-xs tracking-[0.16em] uppercase">
					Ascendency Labs <span className="text-primary">/</span> Free and
					open source
				</p>

				<div className="mt-6 grid gap-10 lg:grid-cols-12 lg:items-end">
					<h1
						id="hero-heading"
						className="font-display text-[clamp(3rem,1.6rem+5.4vw,6.25rem)] leading-[1.02] tracking-[-0.015em] text-balance lg:col-span-8"
					>
						Cut video in your browser.{" "}
						<em className="text-ink-2">Your footage never leaves your device.</em>
					</h1>

					<div className="flex flex-col gap-6 lg:col-span-4 lg:pb-3">
						<p className="text-ink-2 max-w-[42ch] text-lg leading-[1.55]">
							A multi-track video editor that runs entirely in your browser. No
							account, no uploads, no watermark on your exports.
						</p>
						<div className="flex flex-wrap gap-3">
							<Button
								asChild
								className="bg-primary text-primary-foreground hover:bg-primary/90 h-12 px-6 text-base"
							>
								<Link href="/projects">
									Open the editor
									<ArrowRight />
								</Link>
							</Button>
							<Button asChild variant="outline" className="border-line-strong h-12 bg-transparent px-6 text-base">
								<a href={SOCIAL_LINKS.github} target="_blank" rel="noopener noreferrer">
									<HugeiconsIcon icon={GithubIcon} />
									Read the source
								</a>
							</Button>
						</div>
						<p className="text-muted-foreground font-mono text-xs">
							Works best in Chrome or Edge on a laptop or desktop.
						</p>
					</div>
				</div>

				<ProductFrame className="mt-[clamp(3rem,2rem+4vw,6rem)]" />
			</div>
		</section>
	);
}
