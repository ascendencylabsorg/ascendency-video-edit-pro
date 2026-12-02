import { getRendererBuildInfo } from "opencut-wasm";
import { z } from "@/utils/zod";

const buildInfoSchema = z.object({
	crateVersion: z.string(),
	sourceDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
	effectShaderIds: z.array(z.string()),
	colourContract: z.string(),
});

export type RendererBuildInfo = z.infer<typeof buildInfoSchema>;
let cached: RendererBuildInfo | undefined;

declare global {
	interface Window {
		__RENDERER_BUILD__?: RendererBuildInfo;
	}
}

/** Read provenance from the loaded WASM, never from a parallel JS version constant. */
export function readRendererBuildInfo(): RendererBuildInfo {
	cached ??= buildInfoSchema.parse(JSON.parse(getRendererBuildInfo()));
	if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
		window.__RENDERER_BUILD__ = cached;
	}
	return cached;
}
