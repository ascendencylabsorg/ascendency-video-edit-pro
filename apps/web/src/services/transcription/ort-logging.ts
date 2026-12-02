/**
 * ONNX Runtime logging for the transcription worker.
 *
 * At its default level ONNX Runtime writes warnings such as "Some nodes were not assigned to the preferred execution
 * providers" through console.error, twice per transcription (seen live on 2 Dec 2026). They are not failures, but they
 * break the editor's "no console errors" rule. Only ERROR and FATAL are logged from here on; real failures still
 * appear, both in the console and as the worker's init-error / transcribe-error messages.
 */

/** ONNX Runtime severities: 0 verbose, 1 info, 2 warning, 3 error, 4 fatal. Messages below this level are dropped. */
export const ORT_LOG_SEVERITY_ERROR = 3 as const;

/** Passed to every inference session the transcriber creates. */
export const TRANSCRIBER_SESSION_OPTIONS = { logSeverityLevel: ORT_LOG_SEVERITY_ERROR } as const;

type OrtEnv = { logLevel?: "verbose" | "info" | "warning" | "error" | "fatal" } | undefined;

/** Sets ONNX Runtime's global log level so only errors and fatal errors are written. */
export function quietOrtWarnings(ortEnv: OrtEnv): void {
	if (ortEnv) ortEnv.logLevel = "error";
}
