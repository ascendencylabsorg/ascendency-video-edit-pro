import { expect, test } from "bun:test";
import { versionName } from "@/history/versions";

test("names a copy after the day and time it was saved", () => {
	expect(
		versionName({ name: "My film", at: new Date(2026, 11, 5, 18, 42) }),
	).toBe("My film (version 5 Dec 18:42)");
});

test("strips an earlier version suffix before adding the new one", () => {
	expect(
		versionName({
			name: "My film (version 4 Dec 09:05)",
			at: new Date(2026, 0, 3, 9, 5),
		}),
	).toBe("My film (version 3 Jan 09:05)");
});

test("cuts a long name to 60 characters", () => {
	expect(
		versionName({ name: "a".repeat(80), at: new Date(2026, 11, 5, 18, 42) }),
	).toBe(`${"a".repeat(60)} (version 5 Dec 18:42)`);
});

test("falls back to Project for an empty name", () => {
	expect(versionName({ name: "   ", at: new Date(2026, 11, 5, 18, 42) })).toBe(
		"Project (version 5 Dec 18:42)",
	);
});
