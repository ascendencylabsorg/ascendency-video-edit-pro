import { MAKER } from "@/site/brand";
import { cn } from "@/utils/ui";

/** "Free · Made by Ascendency Labs", linking to us. On every screen: the software advertises who made it. */
export function MadeBy({ className }: { className?: string }) {
	return (
		<a
			href={MAKER.url}
			target="_blank"
			rel="noopener noreferrer"
			className={cn(
				"border-border hover:border-primary hover:text-foreground text-ink-2 inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs whitespace-nowrap transition-colors",
				className,
			)}
			title={`${MAKER.tagline}. Visit ${MAKER.name}.`}
		>
			<span className="text-constructive font-semibold">Free</span>
			<span aria-hidden>·</span>
			<span>
				Made by <span className="text-foreground font-semibold">{MAKER.name}</span>
			</span>
		</a>
	);
}
