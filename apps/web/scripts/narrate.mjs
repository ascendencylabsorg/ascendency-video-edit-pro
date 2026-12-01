#!/usr/bin/env node
/**
 * Renders the onboarding narration (welcome, tour, help) with natural Kokoro voices, so the static site can read itself
 * aloud with no server and no per-use cost.
 *
 * Needs the local Kokoro server (cb-system tools/readaloud/neural/server.py on 127.0.0.1:5151) and ffmpeg. Writes, per voice:
 *   public/narration/<voice>/<id>.m4a   AAC audio
 *   public/narration/<voice>/<id>.json  { textHash, duration, words: [{ loc, len, start, end }] }
 * `loc`/`len` are UTF-16 offsets into the exact text shown on screen, so each spoken word lights up exactly one shown word.
 *
 * Usage: node scripts/narrate.mjs [--server http://127.0.0.1:5151]
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const server = process.argv.includes("--server") ? process.argv[process.argv.indexOf("--server") + 1] : "http://127.0.0.1:5151";
const script = JSON.parse(readFileSync(join(root, "src/onboarding/script.json"), "utf8"));

export const textHash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

const items = [script.welcome, ...script.tour, script.help].map(({ id, body }) => ({ id, text: body }));

for (const voice of script.voices) {
	const dir = join(root, "public/narration", voice.id);
	mkdirSync(dir, { recursive: true });
	for (const { id, text } of items) {
		const response = await fetch(`${server}/synth`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ text, voice: voice.id, speed: 1 }),
		});
		if (!response.ok) throw new Error(`${voice.id}/${id}: HTTP ${response.status}`);
		const { sampleRate, pcm, words } = await response.json();
		const raw = Buffer.from(pcm, "base64");
		const encoded = spawnSync(
			"ffmpeg",
			["-v", "error", "-y", "-f", "f32le", "-ar", String(sampleRate), "-ac", "1", "-i", "pipe:0", "-c:a", "aac", "-b:a", "48k", join(dir, `${id}.m4a`)],
			{ input: raw },
		);
		if (encoded.status !== 0) throw new Error(`${voice.id}/${id}: ffmpeg failed: ${encoded.stderr}`);
		const duration = raw.length / 4 / sampleRate;
		writeFileSync(join(dir, `${id}.json`), JSON.stringify({ textHash: textHash(text), duration: Number(duration.toFixed(3)), words }));
		process.stdout.write(`${voice.id}/${id}: ${duration.toFixed(1)} s, ${words.length} words\n`);
	}
}
