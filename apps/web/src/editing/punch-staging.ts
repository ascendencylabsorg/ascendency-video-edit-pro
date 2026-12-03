import { isLeafChannelData } from "@/animation/channel-data";
import { getChannelValueAtTime, isScalarChannel } from "@/animation/interpolation";
import type { ScalarAnimationChannel, ScalarAnimationKey } from "@/animation/types";
import type { VideoElement } from "@/timeline/types";
import { mediaTime, mediaTimeFromSeconds, roundMediaTime } from "@/wasm";
import type { EditOperation } from "./operations";
import { sliceAnimations } from "./cut-animations";
import { canonicalJson } from "./revision";

/** Refuse distorted input instead of silently changing the other axis outside the requested span. */
export function hasLinkedScale({ element }: { element: VideoElement }): boolean {
	if ((element.params["transform.scaleX"] ?? 1) !== (element.params["transform.scaleY"] ?? 1)) return false;
	const shape = ({ path }: { path: string }) => {
		const data = element.animations?.[path];
		if (!data) return null;
		if (!isLeafChannelData(data) || !isScalarChannel(data)) return path;
		return { ...data, keys: data.keys.map(({ id: _id, ...key }) => key) };
	};
	return canonicalJson(shape({ path: "transform.scaleX" })) === canonicalJson(shape({ path: "transform.scaleY" }));
}

/** Replace scale in the requested span. X is the canonical channel; both axes always get the same curve. */
export function stagePunch({
	element, operation,
}: { element: VideoElement; operation: Extract<EditOperation, { kind: "punch_in" }> }): VideoElement {
	const start = mediaTime({ ticks: mediaTimeFromSeconds({ seconds: operation.startSeconds }) - element.startTime });
	const duration = mediaTimeFromSeconds({ seconds: operation.durationSeconds });
	const end = mediaTime({ ticks: start + duration });
	const ramp = Math.min(mediaTimeFromSeconds({ seconds: operation.rampSeconds ?? 0.12 }), Math.floor(duration / 3));
	const returns = operation.returnToOriginal !== false;
	const easing = operation.easing === "ease_in_out" ? "bezier" : "linear";
	const existing = element.animations?.["transform.scaleX"];
	const previous = isLeafChannelData(existing) && isScalarChannel(existing) ? existing : undefined;
	const base = element.params["transform.scaleX"];
	const fallbackValue = typeof base === "number" ? base : 1;
	const startValue = previous ? getChannelValueAtTime({ channel: previous, time: start, fallbackValue }) : fallbackValue;
	const prefix = sliceAnimations({
		animations: previous ? { scale: previous } : undefined,
		start: mediaTime({ ticks: 0 }), end: start, duration: element.duration, identity: `${element.id}_punch_prefix`,
	})?.scale;
	const before = isLeafChannelData(prefix) && isScalarChannel(prefix) ? prefix.keys.filter((key) => key.time < start) : [];
	const incomingHandle = isLeafChannelData(prefix) && isScalarChannel(prefix) ? prefix.keys.find((key) => key.time === start)?.leftHandle : undefined;
	// A zero ramp is a hard framing cut: the scale steps on the first frame of the span and steps back at its end.
	// The key one tick before the cut holds the previous framing up to the cut frame (keys "hold" outside their range).
	const points: Array<Pick<ScalarAnimationKey, "time" | "value" | "segmentToNext">> = ramp === 0 ? [
		...(start > 0 ? [{ time: mediaTime({ ticks: start - 1 }), value: startValue, segmentToNext: "step" } as const] : []),
		{ time: start, value: operation.scale, segmentToNext: "step" },
		{ time: end, value: returns ? 1 : operation.scale, segmentToNext: "step" },
	] : [
		{ time: start, value: startValue, segmentToNext: easing },
		{ time: mediaTime({ ticks: start + ramp }), value: operation.scale, segmentToNext: "step" },
		...(returns ? [{ time: mediaTime({ ticks: end - ramp }), value: operation.scale, segmentToNext: easing } as const] : []),
		{ time: end, value: returns ? 1 : operation.scale, segmentToNext: "step" },
	];
	const keys: ScalarAnimationKey[] = points.map((point, index) => ({
		...point, id: `punch_${start}_${end}_${index}`, tangentMode: "broken",
		...(index === 0 && incomingHandle ? { leftHandle: incomingHandle } : {}),
		...(point.segmentToNext === "bezier" ? { rightHandle: { dt: roundMediaTime({ time: ramp / 3 }), dv: 0 } } : {}),
		...(index > 0 && points[index - 1].segmentToNext === "bezier" ? { leftHandle: { dt: roundMediaTime({ time: -ramp / 3 }), dv: 0 } } : {}),
	}));
	const channel: ScalarAnimationChannel = {
		keys: [...before, ...(previous?.keys.filter((key) => key.time > end) ?? []), ...keys].sort((a, b) => a.time - b.time),
		extrapolation: { before: "hold", after: "hold" },
	};
	return {
		...element,
		params: { ...element.params, "transform.scaleX": fallbackValue, "transform.scaleY": fallbackValue },
		animations: { ...element.animations, "transform.scaleX": channel, "transform.scaleY": channel },
	};
}
