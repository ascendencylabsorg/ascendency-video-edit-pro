import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exists, internalLinks } from "../check-links.mjs";

describe("internalLinks", () => {
	test("keeps internal paths and ignores external, protocol-relative and build assets", () => {
		const html = `<a href="/privacy/">a</a><a href="https://x.dev/">b</a><a href="//cdn.dev/x">c</a><link href="/_next/static/a.css"><a href="/editor/?project=1">d</a>`;
		expect(internalLinks(html)).toEqual(["/privacy/", "/editor/"]);
	});
});

describe("exists", () => {
	const out = mkdtempSync(join(tmpdir(), "links-"));
	writeFileSync(join(out, "index.html"), "");
	mkdirSync(join(out, "privacy"));
	writeFileSync(join(out, "privacy", "index.html"), "");
	writeFileSync(join(out, "robots.txt"), "");

	test("resolves the root, directory pages and files", () => {
		expect(exists(out, "/")).toBe(true);
		expect(exists(out, "/privacy/")).toBe(true);
		expect(exists(out, "/robots.txt")).toBe(true);
	});

	test("reports missing pages", () => {
		expect(exists(out, "/brand/")).toBe(false);
	});
});
