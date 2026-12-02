"use client";

import { Fragment } from "react";
import { cn } from "@/utils/ui";
import type { SpokenWord } from "./narration";

type Segment = { text: string; wordIndex: number | null; start: number };

/** Splits the shown text at the engine's word offsets (UTF-16, as JavaScript strings are), so word i is exactly spoken word i. */
export function segmentText({ text, words }: { text: string; words: readonly SpokenWord[] }): Segment[] {
	const segments: Segment[] = [];
	let cursor = 0;
	words.forEach((word, index) => {
		if (word.loc < cursor || word.loc + word.len > text.length) return;
		if (word.loc > cursor) segments.push({ text: text.slice(cursor, word.loc), wordIndex: null, start: cursor });
		segments.push({ text: text.slice(word.loc, word.loc + word.len), wordIndex: index, start: word.loc });
		cursor = word.loc + word.len;
	});
	if (cursor < text.length) segments.push({ text: text.slice(cursor), wordIndex: null, start: cursor });
	return segments;
}

/**
 * Text that lights up word by word as it is read aloud: the word being spoken is highlighted, words already spoken are
 * full strength. Click any word to hear from there. `breakBefore` starts a new line at the given offsets (numbered steps).
 */
export function SpokenText({
	text,
	words,
	wordIndex,
	onSeek,
	breakBefore = [],
	className,
}: {
	text: string;
	words: readonly SpokenWord[];
	wordIndex: number;
	onSeek?: (index: number) => void;
	breakBefore?: readonly number[];
	className?: string;
}) {
	const segments = words.length > 0 ? segmentText({ text, words }) : [{ text, wordIndex: null, start: 0 }];
	return (
		<p className={cn("leading-relaxed", className)}>
			{segments.map((segment) => {
				const lineBreak = breakBefore.includes(segment.start) ? <br /> : null;
				if (segment.wordIndex === null) {
					return (
						<Fragment key={segment.start}>
							{lineBreak}
							{segment.text}
						</Fragment>
					);
				}
				const index = segment.wordIndex;
				const isNow = index === wordIndex;
				const isSaid = index < wordIndex;
				return (
					<Fragment key={segment.start}>
						{lineBreak}
						{/* Clicking a word to hear from there is a mouse shortcut; keyboard users have Read aloud and the text itself. */}
						{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
						<span
							data-word={index}
							className={cn(
								"avep-word cursor-pointer rounded-[3px] transition-colors",
								isNow && "avep-word-now bg-primary text-primary-foreground",
								!isNow && isSaid && "text-foreground",
								!isNow && !isSaid && wordIndex >= 0 && "text-foreground/75",
							)}
							onClick={() => onSeek?.(index)}
						>
							{segment.text}
						</span>
					</Fragment>
				);
			})}
		</p>
	);
}
