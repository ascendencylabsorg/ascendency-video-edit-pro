import { create } from "zustand";

export interface ClipJob {
	label: string;
	progress: number;
}

interface ClipJobsStore {
	jobs: Record<string, ClipJob>;
	startJob: (params: { elementId: string; label: string }) => void;
	setJobProgress: (params: { elementId: string; progress: number }) => void;
	endJob: (params: { elementId: string }) => void;
}

function clampProgress({ progress }: { progress: number }): number {
	return Math.min(1, Math.max(0, progress));
}

export const useClipJobsStore = create<ClipJobsStore>()((set) => ({
	jobs: {},

	startJob: ({ elementId, label }) =>
		set((state) => ({
			jobs: { ...state.jobs, [elementId]: { label, progress: 0 } },
		})),

	setJobProgress: ({ elementId, progress }) =>
		set((state) => {
			const job = state.jobs[elementId];
			if (!job) {
				return state;
			}
			return {
				jobs: {
					...state.jobs,
					[elementId]: { ...job, progress: clampProgress({ progress }) },
				},
			};
		}),

	endJob: ({ elementId }) =>
		set((state) => {
			const jobs = { ...state.jobs };
			delete jobs[elementId];
			return { jobs };
		}),
}));

export function useClipJob({
	elementId,
}: {
	elementId: string;
}): ClipJob | undefined {
	return useClipJobsStore((state) => state.jobs[elementId]);
}

export function trackClipJob({
	elementId,
	label,
}: {
	elementId: string;
	label: string;
}): {
	onProgress: (fraction: number) => void;
	end: () => void;
} {
	const { startJob, setJobProgress, endJob } = useClipJobsStore.getState();
	startJob({ elementId, label });
	return {
		onProgress: (fraction) => setJobProgress({ elementId, progress: fraction }),
		end: () => endJob({ elementId }),
	};
}

export function jobText({ job }: { job: ClipJob }): string {
	return `${job.label} ${Math.round(job.progress * 100)}%`;
}
