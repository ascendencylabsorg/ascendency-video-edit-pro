"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** True once running in the browser (false while the static page is pre-rendered), without setting state in an effect. */
export function useIsClient(): boolean {
	return useSyncExternalStore(
		noopSubscribe,
		() => true,
		() => false,
	);
}

const subscribeToSeconds = (onTick: () => void) => {
	const timer = setInterval(onTick, 1000);
	return () => clearInterval(timer);
};

/** The current time in whole seconds (0 while pre-rendering), updated every second. */
export function useSecondsNow(): number {
	return useSyncExternalStore(
		subscribeToSeconds,
		() => Math.floor(Date.now() / 1000),
		() => 0,
	);
}
