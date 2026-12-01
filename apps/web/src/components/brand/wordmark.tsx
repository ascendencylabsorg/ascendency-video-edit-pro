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

type WordmarkProps = {
	className?: string;
};

/** Mark + product name: the serif name carries the identity; one cobalt hairline marks the "playhead". */
export function Wordmark({ className }: WordmarkProps) {
	return (
		<span className={cn("inline-flex items-center gap-2.5", className)}>
			<BrandMark className="size-6" />
			<span aria-hidden className="bg-primary h-5 w-px" />
			<span className="font-display text-[1.375rem] leading-none tracking-tight">
				Video Edit Pro
			</span>
			<span className="sr-only">Ascendency Video Edit Pro, home</span>
		</span>
	);
}
