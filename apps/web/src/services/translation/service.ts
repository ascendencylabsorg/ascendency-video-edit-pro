import type {
	TranslationWorkerMessage,
	TranslationWorkerResponse,
} from "./worker";

export interface TranslationProgress {
	status: "loading-model" | "translating";
	progress: number;
	message?: string;
}

type ProgressCallback = (progress: TranslationProgress) => void;

class TranslationService {
	private worker: Worker | null = null;
	private currentModel: string | null = null;
	private isInitialized = false;
	private isInitializing = false;

	async translate({
		model,
		texts,
		onProgress,
	}: {
		model: string;
		texts: string[];
		onProgress?: ProgressCallback;
	}): Promise<string[]> {
		await this.ensureWorker({ model, onProgress });

		return new Promise((resolve, reject) => {
			if (!this.worker) {
				reject(new Error("Worker not initialized"));
				return;
			}

			onProgress?.({
				status: "translating",
				progress: 0,
				message: "Translating...",
			});

			const handleMessage = (
				event: MessageEvent<TranslationWorkerResponse>,
			) => {
				const response = event.data;

				switch (response.type) {
					case "translate-complete":
						this.worker?.removeEventListener("message", handleMessage);
						resolve(response.texts);
						break;

					case "translate-error":
						this.worker?.removeEventListener("message", handleMessage);
						reject(new Error(response.error));
						break;
				}
			};

			this.worker.addEventListener("message", handleMessage);

			this.worker.postMessage({
				type: "translate",
				texts,
			} satisfies TranslationWorkerMessage);
		});
	}

	terminate() {
		this.worker?.terminate();
		this.worker = null;
		this.isInitialized = false;
		this.isInitializing = false;
		this.currentModel = null;
	}

	private async ensureWorker({
		model,
		onProgress,
	}: {
		model: string;
		onProgress?: ProgressCallback;
	}): Promise<void> {
		const needsNewModel = this.currentModel !== model;

		if (this.worker && this.isInitialized && !needsNewModel) {
			return;
		}

		if (this.isInitializing && !needsNewModel) {
			await this.waitForInit();
			return;
		}

		this.terminate();
		this.isInitializing = true;
		this.isInitialized = false;

		this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
			type: "module",
		});

		return new Promise((resolve, reject) => {
			if (!this.worker) {
				reject(new Error("Failed to create worker"));
				return;
			}

			const handleMessage = (
				event: MessageEvent<TranslationWorkerResponse>,
			) => {
				const response = event.data;

				switch (response.type) {
					case "init-progress":
						onProgress?.({
							status: "loading-model",
							progress: response.progress,
							message: "Getting the language model...",
						});
						break;

					case "init-complete":
						this.worker?.removeEventListener("message", handleMessage);
						this.isInitialized = true;
						this.isInitializing = false;
						this.currentModel = model;
						resolve();
						break;

					case "init-error":
						this.worker?.removeEventListener("message", handleMessage);
						this.isInitializing = false;
						this.terminate();
						reject(new Error(response.error));
						break;
				}
			};

			this.worker.addEventListener("message", handleMessage);

			this.worker.postMessage({
				type: "init",
				model,
			} satisfies TranslationWorkerMessage);
		});
	}

	private waitForInit(): Promise<void> {
		return new Promise((resolve) => {
			const checkInit = () => {
				if (this.isInitialized) {
					resolve();
				} else if (!this.isInitializing) {
					resolve();
				} else {
					setTimeout(checkInit, 100);
				}
			};
			checkInit();
		});
	}
}

export const translationService = new TranslationService();
