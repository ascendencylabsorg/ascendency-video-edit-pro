import { describe, expect, test } from "bun:test";
import { upsertPathKeyframe } from "@/animation/keyframes";
import type { ElementAnimations } from "@/animation/types";
import { getBuiltInElementParams } from "@/params/registry";
import { resolveTextAppearanceAtTime } from "@/text/appearance";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import type { TextElement } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";

const STYLE_KEYS = [
	"stroke.width",
	"shadow.blur",
	"shadow.offsetX",
	"shadow.offsetY",
	"glow.size",
	"curve",
] as const;

const ticks = ({ seconds }: { seconds: number }) =>
	mediaTimeFromSeconds({ seconds });

function textElement({
	params = {},
}: { params?: TextElement["params"] } = {}): TextElement {
	return {
		id: "text_1",
		name: "Title",
		type: "text",
		startTime: ticks({ seconds: 0 }),
		duration: ticks({ seconds: 2 }),
		trimStart: ticks({ seconds: 0 }),
		trimEnd: ticks({ seconds: 0 }),
		params: { content: "Hello", fontSize: 15, color: "#ffffff", ...params },
	};
}

function keyframed({
	element,
	propertyPath,
	keys,
}: {
	element: TextElement;
	propertyPath: string;
	keys: Array<{ atSeconds: number; value: number }>;
}): ElementAnimations {
	const target = resolveAnimationTarget({ element, path: propertyPath });
	if (!target) throw new Error(`No animation target for ${propertyPath}`);
	const animations = keys.reduce<ElementAnimations | undefined>(
		(previous, key) =>
			upsertPathKeyframe({
				animations: previous,
				propertyPath,
				time: ticks({ seconds: key.atSeconds }),
				value: key.value,
				interpolation: target.defaultInterpolation,
				channelLayout: target.channelLayout,
				coerceValue: target.coerceValue,
			}),
		undefined,
	);
	if (!animations) throw new Error(`No keyframes stored for ${propertyPath}`);
	return animations;
}

describe("text style keyframe targets", () => {
	test("every style number is an animation target", () => {
		const element = textElement();
		for (const path of STYLE_KEYS) {
			expect(resolveAnimationTarget({ element, path })).not.toBeNull();
		}
	});

	test("booleans, colours, wrap width and runs are not targets", () => {
		const element = textElement();
		for (const path of [
			"stroke.enabled",
			"stroke.color",
			"shadow.enabled",
			"shadow.color",
			"glow.enabled",
			"glow.color",
			"wrapWidth",
			"runs",
		]) {
			expect(resolveAnimationTarget({ element, path })).toBeNull();
		}
	});

	test("the six style params are keyframable, the rest stay static", () => {
		const params = getBuiltInElementParams({ type: "text" });
		for (const key of STYLE_KEYS) {
			expect(params.find((param) => param.key === key)?.keyframable).not.toBe(
				false,
			);
		}
		expect(params.find((param) => param.key === "wrapWidth")?.keyframable).toBe(
			false,
		);
		expect(params.find((param) => param.key === "runs")?.keyframable).toBe(
			false,
		);
	});
});

describe("resolving text style at a frame time", () => {
	test("glow size interpolates between its keyframes", () => {
		const element = textElement();
		const animations = keyframed({
			element,
			propertyPath: "glow.size",
			keys: [
				{ atSeconds: 0, value: 0 },
				{ atSeconds: 1, value: 0.6 },
			],
		});
		const appearance = resolveTextAppearanceAtTime({
			params: element.params,
			animations,
			localTime: ticks({ seconds: 0.5 }),
		});
		expect(appearance.glow?.size).toBeCloseTo(0.3, 5);
	});

	test("curve interpolates from -100 to 100 through zero", () => {
		const element = textElement();
		const animations = keyframed({
			element,
			propertyPath: "curve",
			keys: [
				{ atSeconds: 0, value: -100 },
				{ atSeconds: 1, value: 100 },
			],
		});
		const appearance = resolveTextAppearanceAtTime({
			params: element.params,
			animations,
			localTime: ticks({ seconds: 0.5 }),
		});
		expect(appearance.curve).toBeCloseTo(0, 5);
	});

	test("without keyframes each style number keeps its static value", () => {
		const params = {
			"stroke.width": 0.2,
			"shadow.blur": 0.3,
			"shadow.offsetX": 0.1,
			"shadow.offsetY": 0.2,
			"glow.size": 0.4,
			curve: 25,
		};
		const appearance = resolveTextAppearanceAtTime({
			params,
			animations: undefined,
			localTime: ticks({ seconds: 0.5 }),
		});
		expect(appearance.stroke.width).toBe(0.2);
		expect(appearance.shadow.blur).toBe(0.3);
		expect(appearance.shadow.offsetX).toBe(0.1);
		expect(appearance.shadow.offsetY).toBe(0.2);
		expect(appearance.glow?.size).toBe(0.4);
		expect(appearance.curve).toBe(25);
	});
});
