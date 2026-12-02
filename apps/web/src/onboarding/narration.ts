"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOnboardingStore } from "./store";

export type SpokenWord = { loc: number; len: number; start: number; end: number };
export type NarrationStatus = "idle" | "loading" | "playing" | "paused" | "ended" | "blocked" | "unavailable";

function isSpokenWord(value: unknown): value is SpokenWord {
	return (
		typeof value === "object" &&
		value !== null &&
		"loc" in value &&
		typeof value.loc === "number" &&
		"len" in value &&
		typeof value.len === "number" &&
		"start" in value &&
		typeof value.start === "number" &&
		"end" in value &&
		typeof value.end === "number"
	);
}

/** Reads a timing file, accepting only well-formed word timings. */
export function parseTiming(value: unknown): SpokenWord[] | null {
	if (typeof value !== "object" || value === null || !("words" in value) || !Array.isArray(value.words)) return null;
	return value.words.every(isSpokenWord) ? value.words : null;
}

/** The last word whose start time has been reached. */
export function wordAt({ words, time }: { words: readonly SpokenWord[]; time: number }): number {
	let index = -1;
	for (let i = 0; i < words.length; i += 1) {
		if (words[i].start <= time) index = i;
		else break;
	}
	return index;
}

type Keyed<T> = { key: string; value: T };
const NO_WORDS: SpokenWord[] = [];

/**
 * Plays one pre-rendered narration clip (natural Kokoro voice) and reports which word is being spoken, from the
 * engine's own word timings. If the browser refuses to play sound before a click, the status is "blocked" and the
 * Play button starts it: never a dead control. If a clip is missing, the status is "unavailable" and the text still
 * teaches the step on its own. State is keyed by clip, so changing step or voice starts clean without resetting
 * state inside an effect.
 */
export function useNarration({ id, onEnded }: { id: string; onEnded?: () => void }) {
	const voice = useOnboardingStore((state) => state.voice);
	const speed = useOnboardingStore((state) => state.speed);
	const key = `/narration/${voice}/${id}`;

	const [timing, setTiming] = useState<Keyed<SpokenWord[] | null> | null>(null);
	const [playback, setPlayback] = useState<Keyed<NarrationStatus> | null>(null);
	const [spoken, setSpoken] = useState<Keyed<number> | null>(null);
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const frameRef = useRef(0);
	const onEndedRef = useRef(onEnded);
	const wordsRef = useRef<SpokenWord[]>([]);

	useEffect(() => {
		onEndedRef.current = onEnded;
	}, [onEnded]);

	const words = timing?.key === key && timing.value ? timing.value : NO_WORDS;
	const failed = timing?.key === key && timing.value === null;
	const status: NarrationStatus = failed ? "unavailable" : playback?.key === key ? playback.value : "idle";
	const wordIndex = spoken?.key === key ? spoken.value : -1;

	useEffect(() => {
		wordsRef.current = words;
	}, [words]);

	useEffect(() => {
		let cancelled = false;
		fetch(`${key}.json`)
			.then((response) => (response.ok ? response.json() : null))
			.then((body: unknown) => {
				if (!cancelled) setTiming({ key, value: parseTiming(body) });
			})
			.catch(() => {
				if (!cancelled) setTiming({ key, value: null });
			});
		const audio = new Audio();
		audio.preload = "none";
		audio.src = `${key}.m4a`;
		audio.preservesPitch = true;
		audioRef.current = audio;
		const handleEnded = () => {
			cancelAnimationFrame(frameRef.current);
			setSpoken({ key, value: Number.MAX_SAFE_INTEGER });
			setPlayback({ key, value: "ended" });
			onEndedRef.current?.();
		};
		const handleError = () => setTiming({ key, value: null });
		audio.addEventListener("ended", handleEnded);
		audio.addEventListener("error", handleError);
		return () => {
			cancelled = true;
			cancelAnimationFrame(frameRef.current);
			audio.pause();
			audio.removeEventListener("ended", handleEnded);
			audio.removeEventListener("error", handleError);
			audio.removeAttribute("src");
			audioRef.current = null;
		};
	}, [key]);

	useEffect(() => {
		if (audioRef.current) audioRef.current.playbackRate = speed;
	}, [speed]);

	const startFollowing = useCallback(() => {
		cancelAnimationFrame(frameRef.current);
		const loop = () => {
			const audio = audioRef.current;
			if (!audio) return;
			setSpoken({ key, value: wordAt({ words: wordsRef.current, time: audio.currentTime }) });
			frameRef.current = requestAnimationFrame(loop);
		};
		frameRef.current = requestAnimationFrame(loop);
	}, [key]);

	const play = useCallback(async () => {
		useOnboardingStore.getState().invalidateTourAdvance();
		const audio = audioRef.current;
		if (!audio || status === "unavailable") return;
		audio.playbackRate = speed;
		if (status === "ended") audio.currentTime = 0;
		setPlayback({ key, value: "loading" });
		try {
			await audio.play();
			setPlayback({ key, value: "playing" });
			startFollowing();
		} catch {
			setPlayback({ key, value: "blocked" });
		}
	}, [key, speed, startFollowing, status]);

	const pause = useCallback(() => {
		useOnboardingStore.getState().invalidateTourAdvance();
		audioRef.current?.pause();
		cancelAnimationFrame(frameRef.current);
		setPlayback({ key, value: "paused" });
	}, [key]);

	const stop = useCallback(() => {
		useOnboardingStore.getState().invalidateTourAdvance();
		const audio = audioRef.current;
		if (audio) {
			audio.pause();
			audio.currentTime = 0;
		}
		cancelAnimationFrame(frameRef.current);
		setSpoken({ key, value: -1 });
		setPlayback({ key, value: "idle" });
	}, [key]);

	const seekToWord = useCallback(
		(index: number) => {
		useOnboardingStore.getState().invalidateTourAdvance();
			const audio = audioRef.current;
			const word = wordsRef.current[index];
			if (!audio || !word) return;
			audio.currentTime = word.start;
			setSpoken({ key, value: index });
			if (status !== "playing") void play();
		},
		[key, play, status],
	);

	return { status, words, wordIndex, play, pause, stop, seekToWord, isPlaying: status === "playing" || status === "loading" };
}
