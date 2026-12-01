import { cn } from "@/utils/ui";

type ProductFrameProps = {
	className?: string;
};

const SHOT_WIDTH = 1600;
const SHOT_HEIGHT = 1000;
/** Where the editor's own playhead sits in both screenshots (x = 1403.5 of 1600), measured from the PNGs. */
const PLAYHEAD_FRACTION = 0.8772;
const FRAME_PADDING = "clamp(0.375rem, 0.2rem + 0.6vw, 0.75rem)";

/**
 * The real editor, framed in brushed steel. The cobalt line is the playhead: the one accent the brand allows,
 * placed where it means something. The screenshots are captured from this build (see docs/design/VISUAL_SYSTEM.md).
 */
export function ProductFrame({ className }: ProductFrameProps) {
	return (
		<figure className={cn("relative", className)}>
			{/* The playhead rises out of the real screenshot: the line above the frame continues the editor's own. */}
			<div
				aria-hidden
				className="pointer-events-none absolute -top-14 z-10 hidden h-14 w-0.5 md:block"
				style={{ left: `calc(${FRAME_PADDING} + (100% - 2 * ${FRAME_PADDING}) * ${PLAYHEAD_FRACTION} - 1px)` }}
			>
				<div className="bg-primary absolute inset-0" />
				<div className="bg-primary absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45" />
				<span className="text-primary absolute -top-1.5 right-4 font-mono text-xs whitespace-nowrap">
					00:00:03:15
				</span>
			</div>
			<div
				className="[background:var(--steel-sheen)] rounded-[14px] [box-shadow:var(--shadow-frame)]"
				style={{ padding: FRAME_PADDING }}
			>
				<img
					src="/landing/editor-light.webp"
					width={SHOT_WIDTH}
					height={SHOT_HEIGHT}
					alt="The editor with a clip on the timeline, a title on a second track, and the preview and properties panels."
					className="block h-auto w-full rounded-lg dark:hidden"
					fetchPriority="high"
				/>
				<img
					src="/landing/editor-dark.webp"
					width={SHOT_WIDTH}
					height={SHOT_HEIGHT}
					alt="The editor in its dark theme, with a clip and a title on the timeline."
					className="hidden h-auto w-full rounded-lg dark:block"
					loading="lazy"
				/>
			</div>
			<figcaption className="text-muted-foreground mt-4 font-mono text-xs">
				The editor as it runs today, in your browser.
			</figcaption>
		</figure>
	);
}
