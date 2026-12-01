import { cn } from "@/utils/ui";

type BrandMarkProps = {
	className?: string;
	title?: string;
};

/** The Ascendency "A" mark. Drawn in currentColor so it follows the theme without image inversion. */
export function BrandMark({ className, title }: BrandMarkProps) {
	return (
		<svg
			viewBox="0 0 64 64"
			className={cn("size-7", className)}
			role={title ? "img" : undefined}
			aria-hidden={title ? undefined : true}
			aria-label={title}
		>
			<path
				fill="currentColor"
				d="M32 6 6 58h12.6l5-10.6h16.8l5 10.6H58L32 6Zm-4.6 33.2L32 29.4l4.6 9.8h-9.2Z"
			/>
			<path
				fill="currentColor"
				opacity=".55"
				d="M27 18.5 32 8.4l5 10.1-5-2.6-5 2.6Z"
			/>
		</svg>
	);
}

/** The product's full name as text: "Ascendency" over "Video Edit Pro". */
export function ProductName({ className }: { className?: string }) {
	return (
		<span className={cn("flex flex-col leading-none", className)}>
			<span className="text-primary font-mono text-[0.6rem] tracking-[0.28em] uppercase">Ascendency</span>
			<span className="font-display text-[1.05rem] tracking-tight whitespace-nowrap">Video Edit Pro</span>
		</span>
	);
}

type WordmarkProps = {
	className?: string;
};

/** Mark + full product name: "Ascendency" (with an E) over "Video Edit Pro"; one accent hairline marks the "playhead". */
export function Wordmark({ className, compact = false }: WordmarkProps & { compact?: boolean }) {
	return (
		<span className={cn("inline-flex items-center gap-2.5", className)}>
			<BrandMark className={compact ? "size-5" : "size-6"} />
			<span aria-hidden className="bg-primary h-6 w-px" />
			<span className="flex flex-col leading-none">
				<span className="text-primary font-mono text-[0.62rem] tracking-[0.28em] uppercase">Ascendency</span>
				<span className={cn("font-display tracking-tight whitespace-nowrap", compact ? "text-[1.05rem]" : "text-[1.1rem] sm:text-[1.375rem]")}>Video Edit Pro</span>
			</span>
		</span>
	);
}
