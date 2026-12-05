/**
 * Bun test preload: provide the browser canvas APIs that mask/text code expects.
 *
 * Node/bun has no `OffscreenCanvas`, so text measurement and mask snapping threw
 * "Failed to create text measurement context" under `bun test`. Tests that need a
 * canvas used to install `@napi-rs/canvas` themselves; doing it once here keeps
 * every suite on the same seam without changing a test's expected values.
 */
import { Canvas } from "@napi-rs/canvas";

if (typeof globalThis.OffscreenCanvas === "undefined") {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
	globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;
}
