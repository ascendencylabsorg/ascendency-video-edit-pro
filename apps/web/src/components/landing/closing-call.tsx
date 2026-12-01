import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "../ui/button";

export function ClosingCall() {
	return (
		<section aria-labelledby="closing-heading" className="bg-inverse text-inverse-foreground">
			<div className="mx-auto grid w-full max-w-[1320px] gap-10 px-[clamp(1rem,0.5rem+2.5vw,3rem)] py-[clamp(4rem,3rem+5vw,8rem)] md:grid-cols-12 md:items-end">
				<h2
					id="closing-heading"
					className="font-display text-[clamp(2.25rem,1.6rem+3vw,4rem)] leading-[1.04] tracking-tight md:col-span-8"
				>
					Start a project. <em className="opacity-75">It takes one click.</em>
				</h2>
				<div className="md:col-span-4 md:justify-self-end">
					<Button
						asChild
						className="bg-inverse-foreground text-inverse hover:bg-inverse-foreground/90 h-12 px-6 text-base"
					>
						<Link href="/projects">
							Open the editor
							<ArrowRight />
						</Link>
					</Button>
				</div>
			</div>
		</section>
	);
}
