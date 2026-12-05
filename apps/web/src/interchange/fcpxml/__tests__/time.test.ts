import { describe, expect, test } from "bun:test";
import { framesToTime, ticksToFrames, ticksToTime } from "../time";

const FPS = { numerator: 30, denominator: 1 };
const NTSC = { numerator: 30000, denominator: 1001 };

describe("framesToTime", () => {
	test("zero frames is 0s", () => {
		expect(framesToTime(0, FPS)).toBe("0s");
	});

	test("whole seconds drop the denominator", () => {
		expect(framesToTime(30, FPS)).toBe("1s");
	});

	test("one frame at 30 fps is 1/30s", () => {
		expect(framesToTime(1, FPS)).toBe("1/30s");
	});

	test("29.97 fps keeps the 1001 timebase", () => {
		expect(framesToTime(1, NTSC)).toBe("1001/30000s");
	});

	test("reduces the fraction", () => {
		expect(framesToTime(45, FPS)).toBe("3/2s");
	});

	test("rejects negative frames", () => {
		expect(() => framesToTime(-1, FPS)).toThrow(RangeError);
	});
});

describe("ticksToTime", () => {
	test("half a second at 30 fps", () => {
		expect(ticksToTime(60_000, FPS)).toBe("1/2s");
	});

	test("ticksToFrames rounds to the nearest frame", () => {
		expect(ticksToFrames(59_999, FPS)).toBe(15);
	});
});
