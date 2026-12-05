import { describe, expect, test } from "bun:test";
import { DEPTH_MAPS, depthColour, depthToRgba } from "../colour-maps";

describe("depthColour", () => {
	test("grey maps depth straight to brightness", () => {
		expect(depthColour({ value: 0, map: "grey" })).toEqual([0, 0, 0]);
		expect(depthColour({ value: 200, map: "grey" })).toEqual([200, 200, 200]);
	});

	test("inverted flips the grey ramp", () => {
		expect(depthColour({ value: 200, map: "inverted" })).toEqual([55, 55, 55]);
	});

	test("heat runs black to red to yellow to white", () => {
		expect(depthColour({ value: 0, map: "heat" })).toEqual([0, 0, 0]);
		expect(depthColour({ value: 85, map: "heat" })).toEqual([255, 0, 0]);
		expect(depthColour({ value: 128, map: "heat" })).toEqual([255, 129, 0]);
		expect(depthColour({ value: 170, map: "heat" })).toEqual([255, 255, 0]);
		expect(depthColour({ value: 255, map: "heat" })).toEqual([255, 255, 255]);
	});

	test("ocean runs from deep blue to pale cyan", () => {
		expect(depthColour({ value: 0, map: "ocean" })).toEqual([0, 0, 64]);
		expect(depthColour({ value: 128, map: "ocean" })).toEqual([112, 128, 160]);
		expect(depthColour({ value: 255, map: "ocean" })).toEqual([224, 255, 255]);
	});

	test("rainbow runs blue to cyan to green to yellow to red", () => {
		expect(depthColour({ value: 0, map: "rainbow" })).toEqual([0, 0, 255]);
		expect(depthColour({ value: 32, map: "rainbow" })).toEqual([0, 128, 255]);
		expect(depthColour({ value: 64, map: "rainbow" })).toEqual([0, 255, 255]);
		expect(depthColour({ value: 128, map: "rainbow" })).toEqual([0, 255, 0]);
		expect(depthColour({ value: 192, map: "rainbow" })).toEqual([255, 255, 0]);
		expect(depthColour({ value: 255, map: "rainbow" })).toEqual([255, 0, 0]);
	});
});

describe("depthToRgba", () => {
	test("expands one depth byte per pixel into opaque RGBA", () => {
		const rgba = depthToRgba({
			values: new Uint8Array([0, 255]),
			width: 2,
			height: 1,
			map: "grey",
		});
		expect(Array.from(rgba)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
	});
});

describe("DEPTH_MAPS", () => {
	test("lists the five maps in order", () => {
		expect(DEPTH_MAPS.map((map) => map.id)).toEqual([
			"grey",
			"inverted",
			"heat",
			"ocean",
			"rainbow",
		]);
	});
});
