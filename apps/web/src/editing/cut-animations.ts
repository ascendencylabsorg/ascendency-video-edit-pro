import { isLeafChannelData } from "@/animation/channel-data";
import { getChannelValueAtTime, isScalarChannel } from "@/animation/interpolation";
import { splitAnimationsAtTime } from "@/animation/keyframes";
import type { AnimationChannel, ChannelData, ElementAnimations } from "@/animation/types";
import { mediaTime, type MediaTime } from "@/wasm";
import { fingerprint } from "./revision";

/** Materialise extrapolation outside the key range before splitting; otherwise a held tail loses its channel. */
function extendChannel({ channel, duration }: { channel: AnimationChannel; duration: MediaTime }): AnimationChannel {
	if (!channel.keys.length) return channel;
	const times = [mediaTime({ ticks: 0 }), duration].filter((time) =>
		time < Math.min(...channel.keys.map((key) => key.time)) || time > Math.max(...channel.keys.map((key) => key.time)),
	);
	if (isScalarChannel(channel)) {
		const lastTime = Math.max(...channel.keys.map((key) => key.time));
		return {
			...channel,
			keys: [...channel.keys.map((key) => key.time === lastTime && duration > lastTime
				? { ...key, segmentToNext: "linear" as const, rightHandle: undefined }
				: key), ...times.map((time) => ({
				id: `boundary_${time}`, time,
				value: getChannelValueAtTime({ channel, time, fallbackValue: channel.keys[0].value }),
				segmentToNext: "linear" as const, tangentMode: "broken" as const,
			}))].sort((a, b) => a.time - b.time),
		};
	}
	return {
		...channel,
		keys: [...channel.keys, ...times.map((time) => ({
			id: `boundary_${time}`, time,
			value: getChannelValueAtTime({ channel, time, fallbackValue: channel.keys[0].value }),
		}))].sort((a, b) => a.time - b.time),
	};
}

function mapData({ data, map }: { data: ChannelData | undefined; map: (channel: AnimationChannel) => AnimationChannel }): ChannelData | undefined {
	if (!data) return data;
	if (isLeafChannelData(data)) return map(data);
	return Object.fromEntries(Object.entries(data).map(([key, channel]) => [key, channel ? map(channel) : undefined]));
}

/** Uses the editor's curve splitter, then replaces its random boundary IDs with stable proposal IDs. */
export function sliceAnimations({
	animations, start, end, duration, identity,
}: {
	animations: ElementAnimations | undefined;
	start: MediaTime;
	end: MediaTime;
	duration: MediaTime;
	identity: string;
}): ElementAnimations | undefined {
	if (!animations) return undefined;
	let sliced: ElementAnimations | undefined = Object.fromEntries(Object.entries(animations).map(([path, data]) => [
		path, mapData({ data, map: (channel) => extendChannel({ channel, duration }) }),
	]));
	if (end < duration) sliced = splitAnimationsAtTime({ animations: sliced, splitTime: end }).leftAnimations;
	if (start > 0) sliced = splitAnimationsAtTime({ animations: sliced, splitTime: start }).rightAnimations;
	if (!sliced) return undefined;
	return Object.fromEntries(Object.entries(sliced).map(([path, data]) => [
		path, mapData({
			data,
			map: (channel) => {
				const linkedPath = path === "transform.scaleX" || path === "transform.scaleY" ? "transform.scale" : path;
				const keys = channel.keys.map((key) => ({ ...key, id: `cut_key_${fingerprint(`${identity}:${linkedPath}:${key.time}`)}` }));
				// Narrow the channel before mapping so scalar and discrete values stay correctly typed.
				if (isScalarChannel(channel)) return { ...channel, keys: channel.keys.map((key, index) => ({ ...key, id: keys[index].id })) };
				return { ...channel, keys: channel.keys.map((key, index) => ({ ...key, id: keys[index].id })) };
			},
		}),
	]));
}
