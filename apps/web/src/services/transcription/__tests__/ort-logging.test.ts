import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { ORT_LOG_SEVERITY_ERROR, TRANSCRIBER_SESSION_OPTIONS, quietOrtWarnings } from "../ort-logging";

/**
 * ONNX Runtime warnings were written to the console as errors during every transcription (live, 2 Dec 2026). The
 * worker now keeps only ERROR and FATAL. These tests check that the warnings are dropped and that real failures still
 * reach the person: as worker error messages, and at a severity ONNX Runtime still logs.
 */

type Posted = { type: string; error?: string };
const posted: Posted[] = [];
const ortEnv: { logLevel?: string; wasm: { wasmPaths?: string } } = { wasm: {} };
let pipelineOptions: Record<string, unknown> | undefined;
let pipelineBehaviour: "fail-init" | "fail-transcribe" = "fail-init";

const originalPostMessage = globalThis.postMessage;
const originalOnMessage = (globalThis as { onmessage?: unknown }).onmessage;

beforeAll(async () => {
	mock.module("@huggingface/transformers", () => ({
		env: { backends: { onnx: ortEnv }, allowLocalModels: true },
		pipeline: async (...args: [task: string, model: string, options: Record<string, unknown>]) => {
			pipelineOptions = args[2];
			if (pipelineBehaviour === "fail-init") throw new Error("Can't create a session: model file is corrupt");
			return async () => {
				throw new Error("Transcription failed inside ONNX Runtime: out of memory");
			};
		},
	}));
	(globalThis as { postMessage: unknown }).postMessage = (message: Posted) => posted.push(message);
	await import("../worker");
});

afterAll(() => {
	(globalThis as { postMessage: unknown }).postMessage = originalPostMessage;
	(globalThis as { onmessage?: unknown }).onmessage = originalOnMessage;
});

async function send(data: unknown): Promise<void> {
	const handler: unknown = Reflect.get(globalThis, "onmessage");
	if (typeof handler !== "function") throw new Error("the worker did not install onmessage");
	await handler({ data });
}

describe("ONNX Runtime logging in the transcription worker", () => {
	test("only errors and fatal errors are logged: warnings, info and verbose are dropped", () => {
		expect(ORT_LOG_SEVERITY_ERROR).toBe(3);
		expect(TRANSCRIBER_SESSION_OPTIONS.logSeverityLevel).toBe(3);
		const env: { logLevel?: "verbose" | "info" | "warning" | "error" | "fatal" } = { logLevel: "warning" };
		quietOrtWarnings(env);
		expect(env.logLevel).toBe("error");
		expect(() => quietOrtWarnings(undefined)).not.toThrow();
	});

	test("the worker sets the global level and passes the session level to every model session", async () => {
		expect(ortEnv.logLevel).toBe("error");
		pipelineBehaviour = "fail-init";
		await send({ type: "init", modelId: "onnx-community/whisper-small" });
		expect(pipelineOptions?.session_options).toEqual({ logSeverityLevel: 3 });
	});

	test("a real failure while loading the model still reaches the person", async () => {
		posted.length = 0;
		pipelineBehaviour = "fail-init";
		await send({ type: "init", modelId: "onnx-community/whisper-small" });
		expect(posted).toContainEqual({ type: "init-error", error: "Can't create a session: model file is corrupt" });
	});

	test("a real failure while transcribing still reaches the person", async () => {
		pipelineBehaviour = "fail-transcribe";
		await send({ type: "init", modelId: "onnx-community/whisper-small" });
		posted.length = 0;
		await send({ type: "transcribe", audio: new Float32Array(16000), language: "en" });
		expect(posted).toContainEqual({
			type: "transcribe-error",
			error: "Transcription failed inside ONNX Runtime: out of memory",
		});
	});
});
