import { describe, expect, test } from "bun:test";
import { formatChapterTime } from "@/timeline/bookmarks/chapters";
import { presentationPageHtml } from "../presentation";

const html = presentationPageHtml({
	title: "My film",
	videoFileName: "talk.mp4",
	chapters: [],
});

describe("presentationPageHtml", () => {
	test("is one document with the video and the title", () => {
		expect(html.startsWith("<!doctype html>")).toBe(true);
		expect(html).toContain('src="talk.mp4"');
		expect(html).toContain("<h1>My film</h1>");
		expect(html).toContain("<title>My film</title>");
	});

	test("escapes the title for markup and attributes", () => {
		const dangerous = presentationPageHtml({
			title: "<script>alert(1)</script>",
			videoFileName: "talk.mp4",
			chapters: [],
		});
		expect(dangerous).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(dangerous).not.toContain("<script>alert(1)");
	});

	test("lists chapters in time order with the review page's stamps", () => {
		const ordered = presentationPageHtml({
			title: "My film",
			videoFileName: "talk.mp4",
			chapters: [
				{ time: 720_000, note: "Second" },
				{ time: 0, note: "First" },
			],
		});
		expect(ordered.indexOf("First")).toBeLessThan(ordered.indexOf("Second"));
		expect(ordered).toContain(formatChapterTime({ seconds: 0 }));
		expect(ordered).toContain(formatChapterTime({ seconds: 6 }));
		expect(formatChapterTime({ seconds: 6 })).toBe("00:06");
	});

	test("labels a chapter without a note by its sorted position", () => {
		const labelled = presentationPageHtml({
			title: "My film",
			videoFileName: "talk.mp4",
			chapters: [{ time: 720_000 }, { time: 0, note: "Opening" }],
		});
		expect(labelled).toContain("Chapter 2");
	});

	test("leaves the list out when there are no chapters", () => {
		expect(html).not.toContain('<ol id="chapters"');
		expect(html).not.toContain("Chapters");
		expect(html).toContain("<video");
	});

	test("is watch-only, with nothing to fill in or save", () => {
		expect(html).not.toContain("<textarea");
		expect(html).not.toContain("<input");
		expect(html).not.toContain("<form");
		expect(html).not.toContain("download");
	});

	test("links to the project once from the footer and loads nothing else", () => {
		const matches = html.match(/http/g) ?? [];
		expect(matches).toHaveLength(1);
		expect(html).toContain(
			'href="https://github.com/ascendencylabsorg/ascendency-video-edit-pro" rel="noopener"',
		);
		expect(html).toContain("Made with Ascendency Video Edit Pro. Free.");
	});
});
