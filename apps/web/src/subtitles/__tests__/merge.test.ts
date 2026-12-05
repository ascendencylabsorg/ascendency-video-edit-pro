import { describe, expect, test } from "bun:test";
import { planCaptionMerge } from "../merge";

const text = ({
	id,
	startTime,
	duration,
	content,
}: {
	id: string;
	startTime: number;
	duration: number;
	content: unknown;
}) => ({ id, type: "text", startTime, duration, params: { content } });

const TWO_ADJACENT = [
	{
		id: "track-text",
		elements: [
			text({ id: "one", startTime: 0, duration: 10, content: "Hello" }),
			text({ id: "two", startTime: 10, duration: 15, content: "world" }),
		],
	},
];

describe("planCaptionMerge", () => {
	test("merges two adjacent captions into the first one", () => {
		expect(
			planCaptionMerge({
				tracks: TWO_ADJACENT,
				selected: [
					{ trackId: "track-text", elementId: "one" },
					{ trackId: "track-text", elementId: "two" },
				],
			}),
		).toEqual({
			trackId: "track-text",
			keepElementId: "one",
			content: "Hello world",
			duration: 25,
			removeElementIds: ["two"],
		});
	});

	test("orders the selection by time, not by selection order", () => {
		const plan = planCaptionMerge({
			tracks: [
				{
					id: "track-text",
					elements: [
						text({ id: "a", startTime: 0, duration: 10, content: "A" }),
						text({ id: "b", startTime: 10, duration: 10, content: "B" }),
						text({ id: "c", startTime: 20, duration: 10, content: "C" }),
					],
				},
			],
			selected: [
				{ trackId: "track-text", elementId: "c" },
				{ trackId: "track-text", elementId: "a" },
				{ trackId: "track-text", elementId: "b" },
			],
		});

		expect(plan).toEqual({
			trackId: "track-text",
			keepElementId: "a",
			content: "A B C",
			duration: 30,
			removeElementIds: ["b", "c"],
		});
	});

	test("spans a gap when nothing else sits inside it", () => {
		const plan = planCaptionMerge({
			tracks: [
				{
					id: "track-text",
					elements: [
						text({ id: "a", startTime: 0, duration: 10, content: "Hello" }),
						text({ id: "b", startTime: 20, duration: 10, content: "world" }),
					],
				},
			],
			selected: [
				{ trackId: "track-text", elementId: "a" },
				{ trackId: "track-text", elementId: "b" },
			],
		});

		expect(plan?.content).toBe("Hello world");
		expect(plan?.duration).toBe(30);
	});

	test("refuses to merge across an unselected clip", () => {
		expect(
			planCaptionMerge({
				tracks: [
					{
						id: "track-text",
						elements: [
							text({ id: "a", startTime: 0, duration: 10, content: "Hello" }),
							text({ id: "middle", startTime: 12, duration: 5, content: "x" }),
							text({ id: "b", startTime: 20, duration: 10, content: "world" }),
						],
					},
				],
				selected: [
					{ trackId: "track-text", elementId: "a" },
					{ trackId: "track-text", elementId: "b" },
				],
			}),
		).toBeNull();
	});

	test("returns null for a single selection", () => {
		expect(
			planCaptionMerge({
				tracks: TWO_ADJACENT,
				selected: [{ trackId: "track-text", elementId: "one" }],
			}),
		).toBeNull();
	});

	test("returns null when the selection spans two tracks", () => {
		expect(
			planCaptionMerge({
				tracks: [
					...TWO_ADJACENT,
					{
						id: "track-other",
						elements: [
							text({ id: "three", startTime: 30, duration: 10, content: "!" }),
						],
					},
				],
				selected: [
					{ trackId: "track-text", elementId: "one" },
					{ trackId: "track-other", elementId: "three" },
				],
			}),
		).toBeNull();
	});

	test("returns null when a selected element is not text", () => {
		expect(
			planCaptionMerge({
				tracks: [
					{
						id: "track-text",
						elements: [
							text({ id: "one", startTime: 0, duration: 10, content: "Hello" }),
							{
								id: "video",
								type: "video",
								startTime: 10,
								duration: 10,
								params: {},
							},
						],
					},
				],
				selected: [
					{ trackId: "track-text", elementId: "one" },
					{ trackId: "track-text", elementId: "video" },
				],
			}),
		).toBeNull();
	});

	test("returns null when a selected element is missing", () => {
		expect(
			planCaptionMerge({
				tracks: TWO_ADJACENT,
				selected: [
					{ trackId: "track-text", elementId: "one" },
					{ trackId: "track-text", elementId: "ghost" },
				],
			}),
		).toBeNull();
	});

	test("drops empty content and trims the rest", () => {
		const plan = planCaptionMerge({
			tracks: [
				{
					id: "track-text",
					elements: [
						text({ id: "a", startTime: 0, duration: 10, content: "  Hello  " }),
						text({ id: "b", startTime: 10, duration: 10, content: "   " }),
						text({ id: "c", startTime: 20, duration: 10, content: "world" }),
					],
				},
			],
			selected: [
				{ trackId: "track-text", elementId: "a" },
				{ trackId: "track-text", elementId: "b" },
				{ trackId: "track-text", elementId: "c" },
			],
		});

		expect(plan?.content).toBe("Hello world");
	});

	test("a later clip that ends earlier does not shorten the span", () => {
		const plan = planCaptionMerge({
			tracks: [
				{
					id: "track-text",
					elements: [
						text({ id: "long", startTime: 0, duration: 50, content: "long" }),
						text({ id: "short", startTime: 5, duration: 5, content: "short" }),
					],
				},
			],
			selected: [
				{ trackId: "track-text", elementId: "long" },
				{ trackId: "track-text", elementId: "short" },
			],
		});

		expect(plan).toEqual({
			trackId: "track-text",
			keepElementId: "long",
			content: "long short",
			duration: 50,
			removeElementIds: ["short"],
		});
	});
});
