import {
	env,
	pipeline,
	type TranslationOutput,
	type TranslationPipeline,
} from "@huggingface/transformers";
import {
	TRANSCRIBER_SESSION_OPTIONS,
	quietOrtWarnings,
} from "@/services/transcription/ort-logging";

// Load the ONNX Runtime from this site (public/ort/, copied at build time) instead of a public CDN, so the
// Content-Security-Policy needs no third-party script host. Only model weights (data) come from Hugging Face.
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = "/ort/";
env.allowLocalModels = false;
// Warnings from ONNX Runtime arrive as console errors; keep only real errors (see ort-logging.ts).
quietOrtWarnings(env.backends.onnx);

export type TranslationWorkerMessage =
	{ type: "init"; model: string } | { type: "translate"; texts: string[] };

export type TranslationWorkerResponse =
	| { type: "init-progress"; progress: number }
	| { type: "init-complete" }
	| { type: "init-error"; error: string }
	| { type: "translate-complete"; texts: string[] }
	| { type: "translate-error"; error: string };

let translator: TranslationPipeline | null = null;
let loadedModel: string | null = null;
let lastReportedProgress = -1;
const fileBytes = new Map<string, { loaded: number; total: number }>();

self.onmessage = async (event: MessageEvent<TranslationWorkerMessage>) => {
	const message = event.data;

	switch (message.type) {
		case "init":
			await handleInit({ model: message.model });
			break;
		case "translate":
			await handleTranslate({ texts: message.texts });
			break;
	}
};

async function handleInit({ model }: { model: string }) {
	if (translator && loadedModel === model) {
		self.postMessage({
			type: "init-complete",
		} satisfies TranslationWorkerResponse);
		return;
	}

	lastReportedProgress = -1;
	fileBytes.clear();
	translator = null;
	loadedModel = null;

	try {
		const loaded: TranslationPipeline = await pipeline<"translation">(
			"translation",
			model,
			{
				dtype: "q4",
				device: "auto",
				session_options: TRANSCRIBER_SESSION_OPTIONS,
				progress_callback: (progressInfo: {
					status?: string;
					file?: string;
					loaded?: number;
					total?: number;
				}) => {
					reportInitProgress({ progressInfo });
				},
			},
		);

		translator = loaded;
		loadedModel = model;
		self.postMessage({
			type: "init-complete",
		} satisfies TranslationWorkerResponse);
	} catch (error) {
		self.postMessage({
			type: "init-error",
			error: error instanceof Error ? error.message : "Failed to load model",
		} satisfies TranslationWorkerResponse);
	}
}

function reportInitProgress({
	progressInfo,
}: {
	progressInfo: {
		status?: string;
		file?: string;
		loaded?: number;
		total?: number;
	};
}) {
	const file = progressInfo.file;
	if (!file) return;

	const loaded = progressInfo.loaded ?? 0;
	const total = progressInfo.total ?? 0;

	if (progressInfo.status === "progress" && total > 0) {
		fileBytes.set(file, { loaded, total });
	} else if (progressInfo.status === "done") {
		const existing = fileBytes.get(file);
		if (existing) {
			fileBytes.set(file, {
				loaded: existing.total,
				total: existing.total,
			});
		}
	}

	// sum all bytes
	let totalLoaded = 0;
	let totalSize = 0;
	for (const bytes of fileBytes.values()) {
		totalLoaded += bytes.loaded;
		totalSize += bytes.total;
	}

	if (totalSize === 0) return;

	const overallProgress = (totalLoaded / totalSize) * 100;
	const roundedProgress = Math.floor(overallProgress);

	if (roundedProgress !== lastReportedProgress) {
		lastReportedProgress = roundedProgress;
		self.postMessage({
			type: "init-progress",
			progress: roundedProgress,
		} satisfies TranslationWorkerResponse);
	}
}

function translationTexts({
	output,
}: {
	output: TranslationOutput | TranslationOutput[];
}): string[] {
	const rows: TranslationOutput = [];
	for (const item of output) {
		if (Array.isArray(item)) {
			rows.push(...item);
		} else {
			rows.push(item);
		}
	}
	return rows.map((item) => item.translation_text);
}

async function handleTranslate({ texts }: { texts: string[] }) {
	if (!translator) {
		self.postMessage({
			type: "translate-error",
			error: "Model not initialized",
		} satisfies TranslationWorkerResponse);
		return;
	}

	try {
		const output = await translator(texts);
		self.postMessage({
			type: "translate-complete",
			texts: translationTexts({ output }),
		} satisfies TranslationWorkerResponse);
	} catch (error) {
		self.postMessage({
			type: "translate-error",
			error: error instanceof Error ? error.message : "Translation failed",
		} satisfies TranslationWorkerResponse);
	}
}
