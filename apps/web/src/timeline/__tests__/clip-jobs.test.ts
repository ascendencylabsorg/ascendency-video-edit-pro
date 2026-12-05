import { beforeEach, expect, test } from "bun:test";
import { jobText, trackClipJob, useClipJobsStore } from "@/timeline/clip-jobs";

const actions = () => useClipJobsStore.getState();
const jobs = () => useClipJobsStore.getState().jobs;

beforeEach(() => {
	useClipJobsStore.setState({ jobs: {} });
});

test("tracks progress for a running job", () => {
	actions().startJob({ elementId: "a", label: "Stabilising" });
	expect(jobs().a).toEqual({ label: "Stabilising", progress: 0 });

	actions().setJobProgress({ elementId: "a", progress: 0.42 });

	const job = jobs().a;
	expect(job).toEqual({ label: "Stabilising", progress: 0.42 });
	expect(jobText({ job })).toBe("Stabilising 42%");
});

test("clamps progress into 0..1", () => {
	actions().startJob({ elementId: "a", label: "Stabilising" });

	actions().setJobProgress({ elementId: "a", progress: 1.7 });
	expect(jobs().a?.progress).toBe(1);

	actions().setJobProgress({ elementId: "a", progress: -3 });
	expect(jobs().a?.progress).toBe(0);
});

test("ignores progress for an element with no job", () => {
	actions().setJobProgress({ elementId: "missing", progress: 0.5 });
	expect(jobs().missing).toBeUndefined();
	expect(Object.keys(jobs())).toEqual([]);
});

test("keeps jobs independent and ends only its own", () => {
	actions().startJob({ elementId: "a", label: "Stabilising" });
	actions().startJob({ elementId: "b", label: "Stabilising" });
	actions().setJobProgress({ elementId: "a", progress: 0.2 });
	actions().setJobProgress({ elementId: "b", progress: 0.8 });

	actions().endJob({ elementId: "a" });

	expect(jobs().a).toBeUndefined();
	expect(jobs().b).toEqual({ label: "Stabilising", progress: 0.8 });
});

test("trackClipJob starts a job straight away", () => {
	trackClipJob({ elementId: "a", label: "Reframing" });

	expect(jobs().a).toEqual({ label: "Reframing", progress: 0 });
});

test("trackClipJob forwards progress and clamps it", () => {
	const job = trackClipJob({ elementId: "a", label: "Reframing" });

	job.onProgress(0.5);
	expect(jobs().a?.progress).toBe(0.5);

	job.onProgress(2);
	expect(jobs().a?.progress).toBe(1);

	job.onProgress(-1);
	expect(jobs().a?.progress).toBe(0);
});

test("trackClipJob ends the job once and again harmlessly", () => {
	const job = trackClipJob({ elementId: "a", label: "Reframing" });

	job.end();
	expect(jobs().a).toBeUndefined();

	expect(() => job.end()).not.toThrow();
});

test("renders the job label with a rounded percentage", () => {
	expect(jobText({ job: { label: "Reframing", progress: 0.256 } })).toBe(
		"Reframing 26%",
	);
});
