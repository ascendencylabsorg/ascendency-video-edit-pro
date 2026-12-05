import * as wasmModule from "opencut-wasm";
import {
	applyEffectPasses,
	applyMaskFeather as applyMaskFeatherWasm,
	initializeGpu,
} from "opencut-wasm";
import type { EffectPass, EffectUniformValue } from "@/effects/types";
import { readRendererBuildInfo } from "./build-info";
import { recordRendererBuildInfo } from "@/diagnostics/render-perf";

let gpuAvailable = false;
let initPromise: Promise<void> | null = null;

export function initializeGpuRenderer(): Promise<void> {
	if (!initPromise) {
		recordRendererBuildInfo(readRendererBuildInfo());
		initPromise = initializeGpu()
			.then(() => {
				gpuAvailable = true;
			})
			.catch((error: unknown) => {
				gpuAvailable = false;
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`GPU renderer unavailable: ${message}`);
			});
	}
	return initPromise;
}

export function isGpuAvailable(): boolean {
	return gpuAvailable;
}

export const gpuRenderer = {
	applyEffect({
		source,
		width,
		height,
		passes,
	}: {
		source: OffscreenCanvas;
		width: number;
		height: number;
		passes: EffectPass[];
	}): OffscreenCanvas {
		if (passes.length === 0 || !gpuAvailable) {
			return source;
		}

		return applyEffectPasses({
			source,
			width,
			height,
			passes: serializeEffectPasses(passes),
		});
	},

	applyMaskFeather({
		maskCanvas,
		width,
		height,
		feather,
	}: {
		maskCanvas: OffscreenCanvas;
		width: number;
		height: number;
		feather: number;
	}): OffscreenCanvas {
		if (!gpuAvailable) {
			return maskCanvas;
		}

		return applyMaskFeatherWasm({
			mask: maskCanvas,
			width,
			height,
			feather,
		});
	},

	renderTransition({
		from,
		to,
		width,
		height,
		presetId,
		progress,
		params,
	}: {
		from: OffscreenCanvas;
		to: OffscreenCanvas;
		width: number;
		height: number;
		presetId: string;
		progress: number;
		params?: Record<string, number | number[]>;
	}): OffscreenCanvas {
		if (!gpuAvailable) {
			return from;
		}

		const renderTransition = transitionBindings().renderTransition;
		if (!renderTransition) {
			throw new Error("The wasm package has no transition renderer");
		}

		return renderTransition({
			from,
			to,
			width,
			height,
			presetId,
			progress,
			params: serializeTransitionParams(params),
		});
	},
};

interface TransitionOptions {
	from: OffscreenCanvas;
	to: OffscreenCanvas;
	width: number;
	height: number;
	presetId: string;
	progress: number;
	params?: { name: string; value: number[] }[];
}

interface TransitionBindings {
	renderTransition?: (options: TransitionOptions) => OffscreenCanvas;
}

/**
 * Looked up on the module rather than imported by name: the shipped wasm
 * package can predate the transition bindings, and a missing export should
 * mean a fallback frame, not a module that fails to load.
 */
function transitionBindings(): TransitionBindings {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the wasm package's typings are generated at build time.
	return wasmModule as unknown as TransitionBindings;
}

function serializeEffectPasses(passes: EffectPass[]) {
	return passes.map((pass) => ({
		shader: pass.shader,
		uniforms: Object.entries(pass.uniforms).map(([name, value]) => ({
			name,
			value: normalizeUniformValue(value),
		})),
	}));
}

function normalizeUniformValue(value: EffectUniformValue): number[] {
	return typeof value === "number" ? [value] : value;
}

function serializeTransitionParams(
	params: Record<string, number | number[]> | undefined,
): { name: string; value: number[] }[] {
	return Object.entries(params ?? {}).map(([name, value]) => ({
		name,
		value: typeof value === "number" ? [value] : value,
	}));
}
