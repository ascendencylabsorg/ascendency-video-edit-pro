import { describe, expect, test } from "bun:test";
import { reviewPageHtml } from "../page";

const html = reviewPageHtml({
	title: "My film",
	videoFileName: "my-film.mp4",
	notes: [{ time: 180_000, note: 'a < b & "c"' }],
});

describe("reviewPageHtml", () => {
	test("is one document with the video and the comments", () => {
		expect(html).toContain("<!doctype html>");
		expect(html).toContain("<video");
		expect(html).toContain('src="my-film.mp4"');
		expect(html).toContain("Add comment at this time");
		expect(html).toContain("Download comments");
	});

	test("escapes every piece of project text", () => {
		expect(html).toContain("a &lt; b &amp; &quot;c&quot;");
	});

	test("downloads the same columns bookmarksCsv writes", () => {
		expect(html).toContain("time_seconds,timecode,note,color");
	});

	test("loads nothing from anywhere else", () => {
		expect(html).not.toContain("http://");
		expect(html).not.toContain("https://");
		expect(html).not.toContain("<script src");
	});
});
