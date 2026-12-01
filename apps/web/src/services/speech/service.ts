import type { SpeechWorkerMessage, SpeechWorkerResponse } from "./worker";

export type SpeechProgress = {
	stage: "loading-model" | "speaking";
	progress: number;
};

export type SpeechResult = {
	samples: Float32Array;
	sampleRate: number;
};

/** Runs read-aloud in a background worker so the editor stays responsive while the voice is generated. */
class SpeechService {
	private worker: Worker | null = null;
	private ready: Promise<void> | null = null;

	private ensureWorker(onProgress?: (progress: SpeechProgress) => void): Promise<void> {
		if (this.ready) return this.ready;
		const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
		this.worker = worker;
		this.ready = new Promise<void>((resolve, reject) => {
			const handle = (event: MessageEvent<SpeechWorkerResponse>) => {
				const response = event.data;
				if (response.type === "init-progress") onProgress?.({ stage: "loading-model", progress: response.progress });
				if (response.type === "init-complete") {
					worker.removeEventListener("message", handle);
					resolve();
				}
				if (response.type === "init-error") {
					worker.removeEventListener("message", handle);
					this.terminate();
					reject(new Error(response.error));
				}
			};
			worker.addEventListener("message", handle);
			worker.postMessage({ type: "init" } satisfies SpeechWorkerMessage);
		});
		return this.ready;
	}

	async generate({
		text,
		voiceId,
		speed,
		onProgress,
	}: {
		text: string;
		voiceId: string;
		speed: number;
		onProgress?: (progress: SpeechProgress) => void;
	}): Promise<SpeechResult> {
		await this.ensureWorker(onProgress);
		const worker = this.worker;
		if (!worker) throw new Error("The voice engine is not running");

		return new Promise<SpeechResult>((resolve, reject) => {
			const handle = (event: MessageEvent<SpeechWorkerResponse>) => {
				const response = event.data;
				if (response.type === "generate-progress") onProgress?.({ stage: "speaking", progress: response.progress });
				if (response.type === "generate-complete") {
					worker.removeEventListener("message", handle);
					resolve({ samples: response.samples, sampleRate: response.sampleRate });
				}
				if (response.type === "generate-error" || response.type === "cancelled") {
					worker.removeEventListener("message", handle);
					reject(new Error(response.type === "cancelled" ? "Cancelled" : response.error));
				}
			};
			worker.addEventListener("message", handle);
			worker.postMessage({ type: "generate", text, voiceId, speed } satisfies SpeechWorkerMessage);
		});
	}

	cancel() {
		this.worker?.postMessage({ type: "cancel" } satisfies SpeechWorkerMessage);
	}

	terminate() {
		this.worker?.terminate();
		this.worker = null;
		this.ready = null;
	}
}

export const speechService = new SpeechService();
