import type { TextCanvasContext, TextBlockMeasurement } from "@/text/layout";
import { DEFAULTS } from "@/timeline/defaults";
import { clamp } from "@/utils/math";
import { CORNER_RADIUS_MAX, CORNER_RADIUS_MIN } from "./background";
import {
	drawTextDecoration,
	getTextBackgroundRect,
	measureTextBlock,
	setCanvasLetterSpacing,
} from "./layout";
import { wrapTextLines, sliceLineRuns, type TextRun, type TextLine } from "./runs";
import type { TextAppearance } from "./appearance";
import { curvedGlyphPlacements } from "./curve";
import { letterStates, readLetterFx, type LetterFx, type LetterState } from "./letter-fx";
import { revealText } from "./reveal";
import { FONT_SIZE_SCALE_REFERENCE } from "./typography";

export type TextAlign = "left" | "center" | "right";
export type TextFontWeight = "normal" | "bold" | "800" | "900";
export type TextFontStyle = "normal" | "italic";
export type TextDecoration = "none" | "underline" | "line-through";

const GLOW_PASSES = 2;

export interface TextLayoutParams {
	content: string;
	runs?: TextRun[];
	wrapWidth?: number;
	fontSize: number;
	fontFamily: string;
	fontWeight: TextFontWeight;
	fontStyle: TextFontStyle;
	textAlign: TextAlign;
	textDecoration?: TextDecoration;
	letterSpacing?: number;
	lineHeight?: number;
	/** Typewriter reveal percentage; layout always uses the full text. */
	reveal?: number;
	/** Per-letter animation preset; only the painted glyphs change, never the layout. */
	letterFx?: LetterFx;
	/** Letter animation progress, 0..100; layout always uses the full text. */
	letterProgress?: number;
}

export interface ResolvedTextLayout {
	scaledFontSize: number;
	fontString: string;
	letterSpacing: number;
	lineHeightPx: number;
	fontSizeRatio: number;
	textAlign: TextAlign;
	textDecoration: TextDecoration;
}

export interface MeasuredTextLayout extends ResolvedTextLayout {
	lines: string[];
	lineRuns?: Array<Array<TextRun & { x: number; width: number }>>;
	/** Per-line prefixes to paint while a typewriter reveal is in progress. */
	revealedLines?: string[];
	/** Same runs as `lineRuns`, with the not-yet-revealed tail cut off. */
	revealedLineRuns?: Array<Array<TextRun & { x: number; width: number }>>;
	runPadding: { x: number; y: number };
	lineMetrics: TextMetrics[];
	block: TextBlockMeasurement;
	/** Letter animation carried from the layout params; `none` paints the old way. */
	letterFx: LetterFx;
	/** Letter animation progress, 0..100; 100 paints the old way. */
	letterProgress: number;
}

export interface ResolvedTextBackgroundLike {
	enabled: boolean;
	color: string;
	paddingX: number;
	paddingY: number;
	offsetX: number;
	offsetY: number;
	cornerRadius: number;
}

export function quoteFontFamily({ fontFamily }: { fontFamily: string }): string {
	return `"${fontFamily.replace(/"/g, '\\"')}"`;
}

export function buildTextFontString({
	fontFamily,
	fontWeight,
	fontStyle,
	scaledFontSize,
}: {
	fontFamily: string;
	fontWeight: TextFontWeight;
	fontStyle: TextFontStyle;
	scaledFontSize: number;
}): string {
	const fallback = "";
	return `${fontStyle} ${fontWeight} ${scaledFontSize}px ${quoteFontFamily({ fontFamily })}${fallback}, sans-serif`;
}

export function resolveTextLayout({
	text,
	canvasHeight,
}: {
	text: TextLayoutParams;
	canvasHeight: number;
}): ResolvedTextLayout {
	const scaledFontSize =
		text.fontSize * (canvasHeight / FONT_SIZE_SCALE_REFERENCE);
	const fontWeight = text.fontWeight;
	const fontStyle = text.fontStyle === "italic" ? "italic" : "normal";
	const letterSpacing = text.letterSpacing ?? DEFAULTS.text.letterSpacing;
	const lineHeightPx =
		scaledFontSize * (text.lineHeight ?? DEFAULTS.text.lineHeight);
	const fontSizeRatio = text.fontSize / 15;

	return {
		scaledFontSize,
		fontString: buildTextFontString({
			fontFamily: text.fontFamily,
			fontWeight,
			fontStyle,
			scaledFontSize,
		}),
		letterSpacing,
		lineHeightPx,
		fontSizeRatio,
		textAlign: text.textAlign,
		textDecoration: text.textDecoration ?? "none",
	};
}

export function measureTextLayout({
	text,
	canvasHeight,
	ctx,
}: {
	text: TextLayoutParams;
	canvasHeight: number;
	ctx: TextCanvasContext;
}): MeasuredTextLayout {
	const resolvedLayout = resolveTextLayout({ text, canvasHeight });

	ctx.save();
	ctx.font = resolvedLayout.fontString;
	ctx.textBaseline = "middle";
	setCanvasLetterSpacing({
		ctx,
		letterSpacingPx: resolvedLayout.letterSpacing,
	});
	const reserveWidth = ({ line }: { line: TextLine }) => sliceLineRuns({ line, runs: text.runs ?? [] })
		.reduce((extra, run) => extra + ctx.measureText(run.text).width * ((run.scaleReserve ?? 1) - 1), 0);
	const sourceLines = wrapTextLines({ content: text.content, maxWidth: (text.wrapWidth ?? 0) * resolvedLayout.scaledFontSize, ctx,
		measure: (line) => ctx.measureText(line.text).width + reserveWidth({ line }) });
	const lines = sourceLines.map((line) => line.text);
	const lineMetrics = sourceLines.map((line) => {
		const metrics = ctx.measureText(line.text);
		const extra = reserveWidth({ line });
		return extra ? withReservedWidth({ metrics, extra }) : metrics;
	});
	const lineRuns = text.runs?.length ? sourceLines.map((line) => {
		let prefix = "";
		let reserved = 0;
		return sliceLineRuns({ line, runs: text.runs ?? [] }).map((run) => {
			prefix += run.text;
			const width = ctx.measureText(run.text).width;
			const extra = width * ((run.scaleReserve ?? 1) - 1);
			const x = ctx.measureText(prefix).width - width + reserved + extra / 2;
			reserved += extra;
			return { ...run, x, width };
		});
	}) : undefined;
	// The reveal only trims what is painted: positions and the block size always
	// come from the full text, so typewriter lines never jump as they appear.
	const reveal = clamp({ value: text.reveal ?? 100, min: 0, max: 100 });
	const revealed =
		reveal < 100 ? revealText({ text: text.content, percent: reveal }) : null;
	const revealedLines =
		revealed === null
			? undefined
			: sourceLines.map((line) =>
					revealed.slice(line.start, line.start + line.text.length),
				);
	const revealedLineRuns =
		revealed === null || !lineRuns
			? undefined
			: lineRuns.map((runs, lineIndex) => {
					let budget = revealedLines?.[lineIndex]?.length ?? 0;
					return runs.map((run) => {
						const visible = run.text.slice(
							0,
							Math.max(0, Math.min(run.text.length, budget)),
						);
						budget -= run.text.length;
						return { ...run, text: visible };
					});
				});
	ctx.restore();

	const block = measureTextBlock({
		lineMetrics,
		lineHeightPx: resolvedLayout.lineHeightPx,
	});

	return {
		...resolvedLayout,
		lines,
		lineMetrics,
		lineRuns,
		revealedLines,
		revealedLineRuns,
		runPadding: (lineRuns ?? []).flat().reduce((padding, run) => ({
			x: Math.max(padding.x, run.width * ((run.scale ?? 1) - 1) / 2 + (run.backgroundColor ? resolvedLayout.scaledFontSize * 0.12 : 0)),
			y: Math.max(padding.y, resolvedLayout.scaledFontSize * (((run.scale ?? 1) - 1) / 2 + (run.backgroundColor ? 0.12 : 0))),
		}), { x: 0, y: 0 }),
		block,
		letterFx: readLetterFx({ value: text.letterFx }),
		letterProgress: clamp({ value: text.letterProgress ?? 100, min: 0, max: 100 }),
	};
}

/** TextMetrics properties are prototype getters in browsers, so spread alone loses them. */
function withReservedWidth({ metrics, extra }: { metrics: TextMetrics; extra: number }): TextMetrics {
	return {
		width: metrics.width + extra,
		actualBoundingBoxAscent: metrics.actualBoundingBoxAscent,
		actualBoundingBoxDescent: metrics.actualBoundingBoxDescent,
		actualBoundingBoxLeft: metrics.actualBoundingBoxLeft,
		actualBoundingBoxRight: metrics.actualBoundingBoxRight + extra,
		fontBoundingBoxAscent: metrics.fontBoundingBoxAscent,
		fontBoundingBoxDescent: metrics.fontBoundingBoxDescent,
		emHeightAscent: metrics.emHeightAscent,
		emHeightDescent: metrics.emHeightDescent,
		alphabeticBaseline: metrics.alphabeticBaseline,
		hangingBaseline: metrics.hangingBaseline,
		ideographicBaseline: metrics.ideographicBaseline,
	};
}

interface LetterPaintState {
	states: LetterState[];
	/** First letter index of each line, so the run counts through the whole block. */
	offsets: number[];
}

/**
 * Null whenever the old whole-line paint is what should happen. The animation
 * is resolved at this frame's time into `appearance`; the layout copy only
 * exists for callers that measure and paint from static params.
 */
function letterPaintState({
	layout,
	appearance,
}: {
	layout: MeasuredTextLayout;
	appearance?: TextAppearance;
}): LetterPaintState | null {
	const fx = appearance?.letterFx ?? layout.letterFx;
	const progress = appearance?.letterProgress ?? layout.letterProgress;
	if (fx === "none" || progress >= 100) {
		return null;
	}
	const offsets: number[] = [];
	let count = 0;
	for (const line of layout.lines) {
		offsets.push(count);
		count += Array.from(line).length;
	}
	return {
		states: letterStates({
			count,
			progress,
			fx,
		}),
		offsets,
	};
}

export function drawMeasuredTextLayout({
	ctx,
	layout,
	textColor,
	background,
	backgroundColor,
	appearance,
	textBaseline = "middle",
}: {
	ctx: TextCanvasContext;
	layout: MeasuredTextLayout;
	textColor: string;
	background?: ResolvedTextBackgroundLike | null;
	backgroundColor?: string;
	appearance?: TextAppearance;
	textBaseline?: CanvasTextBaseline;
}): void {
	ctx.save();
	ctx.font = layout.fontString;
	ctx.textAlign = layout.textAlign;
	ctx.textBaseline = textBaseline;
	ctx.fillStyle = textColor;
	setCanvasLetterSpacing({ ctx, letterSpacingPx: layout.letterSpacing });
	// One stencil per paint, shared by every pass and every line of the block.
	const letters = letterPaintState({ layout, appearance });

	if (
		background?.enabled &&
		backgroundColor &&
		backgroundColor !== "transparent" &&
		layout.lines.length > 0
	) {
		const backgroundRect = getTextBackgroundRect({
			textAlign: layout.textAlign,
			block: layout.block,
			background: {
				...background,
				color: backgroundColor,
			},
			fontSizeRatio: layout.fontSizeRatio,
		});
		if (backgroundRect) {
			const p =
				clamp({
					value: background.cornerRadius,
					min: CORNER_RADIUS_MIN,
					max: CORNER_RADIUS_MAX,
				}) / 100;
			const radius =
				(Math.min(backgroundRect.width, backgroundRect.height) / 2) * p;
			ctx.fillStyle = backgroundColor;
			ctx.beginPath();
			ctx.roundRect(
				backgroundRect.left,
				backgroundRect.top,
				backgroundRect.width,
				backgroundRect.height,
				radius,
			);
			ctx.fill();
			ctx.fillStyle = textColor;
		}
	}

	drawRunBackgrounds({ ctx, layout });
	if (appearance?.glow?.enabled && appearance.glow.size > 0) {
		ctx.save();
		ctx.shadowColor = appearance.glow.color;
		ctx.shadowBlur = appearance.glow.size * layout.scaledFontSize;
		ctx.shadowOffsetX = 0;
		ctx.shadowOffsetY = 0;
		for (let pass = 0; pass < GLOW_PASSES; pass++) {
			for (let index = 0; index < layout.lines.length; index++) {
				paintTextLine({ ctx, layout, index, mode: "fill", textColor, curve: appearance.curve, letters });
			}
		}
		ctx.restore();
	}
	if (appearance?.shadow.enabled) {
		ctx.shadowColor = appearance.shadow.color;
		ctx.shadowBlur = appearance.shadow.blur * layout.scaledFontSize;
		ctx.shadowOffsetX = appearance.shadow.offsetX * layout.scaledFontSize;
		ctx.shadowOffsetY = appearance.shadow.offsetY * layout.scaledFontSize;
	}
	if (appearance?.stroke.enabled && appearance.stroke.width > 0) {
		strokeMeasuredTextLayout({ ctx, layout, strokeColor: appearance.stroke.color,
			strokeWidth: appearance.stroke.width * layout.scaledFontSize, textBaseline,
			curve: appearance.curve, letters });
		// The outline already casts the shadow; don't darken it again per colour run.
		ctx.shadowColor = "transparent";
	} else if (appearance?.shadow.enabled && layout.lineRuns) {
		for (let index = 0; index < layout.lines.length; index++) {
			paintTextLine({ ctx, layout, index, mode: "fill", textColor, curve: appearance.curve, letters });
		}
		ctx.shadowColor = "transparent";
	}
	for (let index = 0; index < layout.lines.length; index++) {
		const lineY = index * layout.lineHeightPx - layout.block.visualCenterOffset;
		paintTextLine({ ctx, layout, index, mode: "fill", textColor, curve: appearance?.curve, letters });
		const revealedLine = layout.revealedLines?.[index];
		if (revealedLine === "") continue;
		drawTextDecoration({
			ctx,
			textDecoration: layout.textDecoration,
			lineWidth:
				revealedLine === undefined
					? layout.lineMetrics[index].width
					: ctx.measureText(revealedLine).width,
			lineY,
			metrics: layout.lineMetrics[index],
			scaledFontSize: layout.scaledFontSize,
			textAlign: layout.textAlign,
		});
	}
	ctx.restore();
}

export function strokeMeasuredTextLayout({
	ctx,
	layout,
	strokeColor,
	strokeWidth,
	textBaseline = "middle",
	curve,
	letters,
}: {
	ctx: TextCanvasContext;
	layout: MeasuredTextLayout;
	strokeColor: string;
	strokeWidth: number;
	textBaseline?: CanvasTextBaseline;
	curve?: number;
	letters?: LetterPaintState | null;
}): void {
	ctx.font = layout.fontString;
	ctx.textAlign = layout.textAlign;
	ctx.textBaseline = textBaseline;
	ctx.strokeStyle = strokeColor;
	ctx.lineWidth = strokeWidth;
	ctx.lineJoin = "round";
	ctx.lineCap = "round";
	setCanvasLetterSpacing({ ctx, letterSpacingPx: layout.letterSpacing });

	// The fill pass owns the stencil; reuse it so the outline animates with it.
	const stencil = letters ?? letterPaintState({ layout });
	for (let index = 0; index < layout.lines.length; index++) {
		paintTextLine({ ctx, layout, index, mode: "stroke", curve, letters: stencil });
	}
}

function lineLeft({ layout, index }: { layout: MeasuredTextLayout; index: number }): number {
	const width = layout.lineMetrics[index].width;
	return layout.textAlign === "center" ? -width / 2 : layout.textAlign === "right" ? -width : 0;
}

/** Scale about each word's center, preserving the phrase's measured advances. */
function paintTextLine({ ctx, layout, index, mode, textColor, curve, letters }: {
	ctx: TextCanvasContext; layout: MeasuredTextLayout; index: number;
	mode: "fill" | "stroke"; textColor?: string; curve?: number;
	letters?: LetterPaintState | null;
}): void {
	const y = index * layout.lineHeightPx - layout.block.visualCenterOffset;
	const lineText = layout.revealedLines?.[index] ?? layout.lines[index];
	const runs = layout.revealedLineRuns?.[index] ?? layout.lineRuns?.[index];
	if (!runs?.length) {
		if (!lineText) return;
		if (curve && layout.lines.length === 1) {
			paintCurvedLine({ ctx, layout, index, mode, textColor, curve, lineY: y, text: lineText, letters });
			return;
		}
		if (letters) {
			paintLetterLine({
				ctx,
				layout,
				index,
				mode,
				textColor,
				lineY: y,
				text: lineText,
				letters,
				offset: letters.offsets[index] ?? 0,
			});
			return;
		}
		if (mode === "fill") ctx.fillText(lineText, 0, y);
		else ctx.strokeText(lineText, 0, y);
		return;
	}
	ctx.save();
	ctx.textAlign = "left";
	for (const run of runs) {
		const x = lineLeft({ layout, index }) + run.x;
		const scale = run.scale ?? 1;
		if (run.opacity === 0 || !run.text) continue;
		ctx.save();
		if (run.opacity !== undefined) ctx.globalAlpha *= run.opacity;
		if (scale !== 1) {
			ctx.translate(x + run.width / 2, y);
			ctx.scale(scale, scale);
			ctx.translate(-(x + run.width / 2), -y);
		}
		if (mode === "fill") {
			ctx.fillStyle = run.color ?? textColor ?? ctx.fillStyle;
			ctx.fillText(run.text, x, y);
		} else ctx.strokeText(run.text, x, y);
		ctx.restore();
	}
	ctx.restore();
}

/**
 * Paint one line glyph by glyph with the letter stencil. Every glyph keeps its
 * measured advance, so a hidden letter still reserves its place.
 */
function paintLetterLine({ ctx, layout, index, mode, textColor, lineY, text, letters, offset }: {
	ctx: TextCanvasContext; layout: MeasuredTextLayout; index: number;
	mode: "fill" | "stroke"; textColor?: string; lineY: number; text: string;
	letters: LetterPaintState; offset: number;
}): void {
	const glyphs = Array.from(text);
	const widths = glyphs.map((glyph) => ctx.measureText(glyph).width);
	let x = lineLeft({ layout, index });
	ctx.save();
	ctx.textAlign = "center";
	if (mode === "fill" && textColor) ctx.fillStyle = textColor;
	for (let glyph = 0; glyph < glyphs.length; glyph++) {
		const state = letters.states[offset + glyph];
		const width = widths[glyph];
		if (state && state.alpha !== 0) {
			ctx.save();
			ctx.globalAlpha *= state.alpha;
			ctx.translate(x + width / 2, lineY + state.dy * layout.scaledFontSize);
			if (state.scale !== 1) ctx.scale(state.scale, state.scale);
			if (mode === "fill") ctx.fillText(glyphs[glyph], 0, 0);
			else ctx.strokeText(glyphs[glyph], 0, 0);
			ctx.restore();
		}
		x += width;
	}
	ctx.restore();
}

/** Draw one line glyph by glyph along a curve, keeping the fill/stroke/shadow state. */
function paintCurvedLine({ ctx, layout, index, mode, textColor, curve, lineY, text, letters }: {
	ctx: TextCanvasContext; layout: MeasuredTextLayout; index: number;
	mode: "fill" | "stroke"; textColor?: string; curve: number; lineY: number; text: string;
	letters?: LetterPaintState | null;
}): void {
	const glyphs = Array.from(text);
	const widths = glyphs.map((glyph) => ctx.measureText(glyph).width);
	const placements = curvedGlyphPlacements({ widths, curve });
	const centerX = lineLeft({ layout, index }) + layout.lineMetrics[index].width / 2;
	ctx.save();
	ctx.textAlign = "center";
	if (mode === "fill" && textColor) ctx.fillStyle = textColor;
	for (let glyph = 0; glyph < glyphs.length; glyph++) {
		const placement = placements[glyph];
		const state = letters?.states[glyph];
		if (state?.alpha === 0) continue;
		ctx.save();
		ctx.translate(centerX + placement.x, lineY + placement.y);
		ctx.rotate(placement.angle);
		if (state) {
			ctx.globalAlpha *= state.alpha;
			ctx.translate(0, state.dy * layout.scaledFontSize);
			if (state.scale !== 1) ctx.scale(state.scale, state.scale);
		}
		if (mode === "fill") ctx.fillText(glyphs[glyph], 0, 0);
		else ctx.strokeText(glyphs[glyph], 0, 0);
		ctx.restore();
	}
	ctx.restore();
}

function drawRunBackgrounds({ ctx, layout }: { ctx: TextCanvasContext; layout: MeasuredTextLayout }): void {
	ctx.save();
	ctx.shadowColor = "transparent";
	for (const [index, runs] of (layout.lineRuns ?? []).entries()) {
		for (const run of runs) {
			if (!run.backgroundColor || run.opacity === 0) continue;
			ctx.globalAlpha = run.opacity ?? 1;
			const padding = layout.scaledFontSize * 0.12;
			const scale = run.scale ?? 1;
			const width = run.width * scale + padding * 2;
			const height = layout.scaledFontSize * scale + padding * 2;
			const x = lineLeft({ layout, index }) + run.x + run.width / 2 - width / 2;
			const y = index * layout.lineHeightPx - layout.block.visualCenterOffset - height / 2;
			ctx.fillStyle = run.backgroundColor;
			ctx.beginPath();
			ctx.roundRect(x, y, width, height, layout.scaledFontSize * 0.15);
			ctx.fill();
		}
	}
	ctx.restore();
}
