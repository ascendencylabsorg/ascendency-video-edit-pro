"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import script from "./script.json";
import { NarrationControls } from "./narration-controls";
import { useNarration } from "./narration";
import { SpokenText } from "./spoken-text";
import { useOnboardingStore } from "./store";

const STEPS = script.tour;
const CARD_WIDTH = 384;
const GAP = 14;

/** Puts the editor into the state a step describes before it is spotlit. */
function prepare(stepId: string): void {
	const { setActiveTab } = useAssetsPanelStore.getState();
	if (stepId === "import" || stepId === "add") setActiveTab("media");
	if (stepId === "director" || stepId === "protect") setActiveTab("director");
}

type Box = { top: number; left: number; width: number; height: number };

function measure(target: string): Box | null {
	const element = document.querySelector(`[data-tour="${target}"]`);
	if (!element) return null;
	const rect = element.getBoundingClientRect();
	if (rect.width === 0 || rect.height === 0) return null;
	return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

/** Places the card beside the spotlit control, inside the window. */
function cardPosition({ box, cardHeight }: { box: Box | null; cardHeight: number }): { top: number; left: number } {
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const width = Math.min(CARD_WIDTH, vw - 2 * GAP);
	if (!box) return { top: Math.max(GAP, (vh - cardHeight) / 2), left: (vw - width) / 2 };
	const clampLeft = (left: number) => Math.min(Math.max(GAP, left), vw - width - GAP);
	const clampTop = (top: number) => Math.min(Math.max(GAP, top), vh - cardHeight - GAP);
	if (box.top + box.height + GAP + cardHeight <= vh) return { top: box.top + box.height + GAP, left: clampLeft(box.left) };
	if (box.top - GAP - cardHeight >= 0) return { top: box.top - GAP - cardHeight, left: clampLeft(box.left) };
	if (box.left + box.width + GAP + width <= vw) return { top: clampTop(box.top), left: box.left + box.width + GAP };
	if (box.left - GAP - width >= 0) return { top: clampTop(box.top), left: box.left - GAP - width };
	return { top: clampTop(vh - cardHeight - GAP), left: clampLeft(box.left) };
}

/**
 * The guided tour (CB V1 onboarding standard): spotlights the real control, sets the editor up for the step, reads
 * itself aloud with the spoken word highlighted, moves on when the narration ends, and can be paused, stepped, sped up
 * or slowed down, and closed at any time. Arrow keys move; Escape closes.
 */
export function Tour() {
	const isOpen = useOnboardingStore((state) => state.tourOpen);
	const step = useOnboardingStore((state) => state.tourStep);
	const setStep = useOnboardingStore((state) => state.setTourStep);
	const closeTour = useOnboardingStore((state) => state.closeTour);
	const [box, setBox] = useState<Box | null>(null);
	const [cardHeight, setCardHeight] = useState(260);
	const autoAdvance = useOnboardingStore((state) => state.tourAutoAdvance);
	const setAutoAdvance = useOnboardingStore((state) => state.setTourAutoAdvance);
	const cardRef = useRef<HTMLDivElement>(null);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const current = STEPS[Math.min(step, STEPS.length - 1)];
	const isLast = step >= STEPS.length - 1;

	const next = useCallback(() => {
		if (isLast) closeTour();
		else setStep(step + 1);
	}, [closeTour, isLast, setStep, step]);
	const back = useCallback(() => setStep(Math.max(0, step - 1)), [setStep, step]);

	const scheduleTourAdvance = useOnboardingStore((state) => state.scheduleTourAdvance);

	// Leaving the page with the tour open must not leave the editor's shortcuts held.
	useEffect(
		() => () => {
			if (useOnboardingStore.getState().tourOpen) useOnboardingStore.getState().closeTour();
		},
		[],
	);
	const narration = useNarration({
		id: current.id,
		onEnded: () => {
			if (autoAdvance && !isLast) scheduleTourAdvance({ fromStep: step, delayMs: 700 });
		},
	});
	const { play, stop } = narration;

	// Each step: set the editor up, spotlight the control, focus the title and start reading.
	useEffect(() => {
		if (!isOpen) return;
		prepare(current.id);
		const timer = window.setTimeout(() => {
			setBox(measure(current.target));
			titleRef.current?.focus();
			if (autoAdvance) void play();
		}, 260);
		return () => window.clearTimeout(timer);
		// play is recreated as the clip loads; the step change alone should start it.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isOpen, current.id, current.target]);

	useEffect(() => {
		if (!isOpen) return;
		const update = () => setBox(measure(current.target));
		window.addEventListener("resize", update);
		window.addEventListener("scroll", update, true);
		return () => {
			window.removeEventListener("resize", update);
			window.removeEventListener("scroll", update, true);
		};
	}, [isOpen, current.target]);

	useEffect(() => {
		const card = cardRef.current;
		if (!isOpen || !card) return;
		const observer = new ResizeObserver(() => setCardHeight(card.offsetHeight));
		observer.observe(card);
		return () => observer.disconnect();
	}, [isOpen]);

	useEffect(() => {
		if (!isOpen) {
			stop();
			return;
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				closeTour();
			} else if (event.key === "ArrowRight") {
				event.preventDefault();
				next();
			} else if (event.key === "ArrowLeft") {
				event.preventDefault();
				back();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [isOpen, back, closeTour, next, stop]);

	if (!isOpen || typeof document === "undefined") return null;
	const position = cardPosition({ box, cardHeight });
	const pad = 6;

	return createPortal(
		<div className="avep-tour fixed inset-0 z-[200]" role="dialog" aria-modal="true" aria-labelledby="avep-tour-title">
			{box ? (
				<div
					aria-hidden
					className="ring-primary pointer-events-none fixed rounded-md ring-2 transition-all duration-300"
					style={{
						top: box.top - pad,
						left: box.left - pad,
						width: box.width + pad * 2,
						height: box.height + pad * 2,
						boxShadow: "0 0 0 200vmax rgba(0, 0, 0, 0.62), 0 0 24px var(--primary)",
					}}
				/>
			) : (
				<div aria-hidden className="fixed inset-0 bg-black/60" />
			)}
			<div
				ref={cardRef}
				className="bg-popover text-popover-foreground border-primary/40 fixed space-y-3 rounded-lg border p-5 shadow-2xl transition-[top,left] duration-300"
				style={{ top: position.top, left: position.left, width: Math.min(CARD_WIDTH, window.innerWidth - 2 * GAP) }}
			>
				<div className="flex items-start justify-between gap-3">
					<div>
						<p className="text-primary font-mono text-[0.65rem] tracking-[0.25em] uppercase">
							Guided tour · step {step + 1} of {STEPS.length}
						</p>
						<h2 id="avep-tour-title" ref={titleRef} tabIndex={-1} className="font-display mt-1 text-[1.35rem] leading-tight outline-none">
							{current.title}
						</h2>
					</div>
					<Button type="button" variant="ghost" size="icon" className="-mt-1 -mr-2 size-8" onClick={closeTour} aria-label="Close the tour">
						<X className="size-4" />
					</Button>
				</div>
				<SpokenText text={current.body} words={narration.words} wordIndex={narration.wordIndex} onSeek={narration.seekToWord} className="text-[0.98rem]" />
				<NarrationControls
					status={narration.status}
					onPlay={() => {
						setAutoAdvance(true);
						void narration.play();
					}}
					onPause={() => {
						setAutoAdvance(false);
						narration.pause();
					}}
				/>
				<div className="border-border flex items-center justify-between border-t pt-3">
					<Button type="button" variant="ghost" size="sm" onClick={closeTour}>
						Skip tour
					</Button>
					<div className="flex gap-2">
						<Button type="button" variant="outline" size="sm" onClick={back} disabled={step === 0}>
							Back
						</Button>
						<Button type="button" size="sm" onClick={next}>
							{isLast ? "Finish" : "Next"}
						</Button>
					</div>
				</div>
			</div>
		</div>,
		document.body,
	);
}
