import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import script from "../script.json";
import { segmentText } from "../spoken-text";

const web = join(import.meta.dir, "../../..");
const passages = [script.welcome, ...script.tour, script.help].map(({ id, body }) => ({ id, text: body }));
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

describe("V1 read aloud: narration matches what is on screen", () => {
	test("every passage has a clip and word timings in every voice, made from exactly the text shown", () => {
		for (const voice of script.voices) {
			for (const { id, text } of passages) {
				const base = join(web, "public/narration", voice.id, id);
				expect(existsSync(`${base}.m4a`)).toBe(true);
				const timing = JSON.parse(readFileSync(`${base}.json`, "utf8"));
				expect(timing.textHash).toBe(hash(text));
				expect(timing.words.length).toBeGreaterThan(3);
			}
		}
	});

	test("each voice is its own recording (no two voices share a clip)", () => {
		for (const { id } of passages) {
			const digests = script.voices.map((voice) => hash(readFileSync(join(web, "public/narration", voice.id, `${id}.m4a`)).toString("base64")));
			expect(new Set(digests).size).toBe(script.voices.length);
		}
	});

	test("every spoken word lands on exactly the shown word, in order", () => {
		for (const { id, text } of passages) {
			const { words } = JSON.parse(readFileSync(join(web, "public/narration/bf_emma", `${id}.json`), "utf8"));
			const segments = segmentText({ text, words });
			expect(segments.map((segment) => segment.text).join("")).toBe(text);
			const spoken = segments.filter((segment) => segment.wordIndex !== null);
			expect(spoken.length).toBe(words.length);
			for (const segment of spoken) expect(segment.text.trim().length).toBeGreaterThan(0);
			const starts = words.map((word: { start: number }) => word.start);
			expect([...starts].sort((a, b) => a - b)).toEqual(starts);
		}
	});
});

describe("V1 theme and clock", () => {
	const css = readFileSync(join(web, "src/app/globals.css"), "utf8");
	const block = (selector: string) => {
		const start = css.indexOf(`${selector} {`);
		return css.slice(start, css.indexOf("}", start));
	};
	const token = ({ selector, name }: { selector: string; name: string }) => block(selector).match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`))?.[1] ?? "";
	const luminance = (hex: string) => {
		const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
		return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
	};
	const ratio = ({ a, b }: { a: string; b: string }) => {
		const [x, y] = [luminance(a), luminance(b)];
		return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
	};

	test("the clock time is at least 7:1 against its plate in every theme", () => {
		const clockBlocks = [":root {\n  --clock-bg", ".jarvis", ".black"];
		const light = css.slice(css.indexOf(clockBlocks[0]));
		const lightBg = light.match(/--clock-bg:\s*(#[0-9A-Fa-f]{6})/)?.[1] ?? "";
		const lightFg = light.match(/--clock-fg:\s*(#[0-9A-Fa-f]{6})/)?.[1] ?? "";
		expect(ratio({ a: lightBg, b: lightFg })).toBeGreaterThanOrEqual(7);
		for (const selector of [".jarvis", ".black"]) {
			expect(ratio({ a: token({ selector, name: "clock-bg" }), b: token({ selector, name: "clock-fg" }) })).toBeGreaterThanOrEqual(7);
		}
	});

	test("J.A.R.V.I.S. is the default theme and white is never the default", () => {
		const layout = readFileSync(join(web, "src/app/layout.tsx"), "utf8");
		expect(layout).toContain('defaultTheme="jarvis"');
		expect(layout).toContain('themes={["jarvis", "black", "light"]}');
		expect(token({ selector: ".jarvis", name: "background" })).toBe("#02060A");
		expect(token({ selector: ".black", name: "background" })).toBe("#000000");
	});
});
