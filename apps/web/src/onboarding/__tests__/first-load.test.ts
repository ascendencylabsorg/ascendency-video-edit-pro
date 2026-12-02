import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * V1 first open: the header, clock, welcome, tour and help must work before the 3 MB WebAssembly engine arrives. A
 * static import that reaches `opencut-wasm` from a route's shell makes the whole page wait for it (measured live on
 * 2 Dec 2026: 30 s or more with nothing on screen). Dynamic `import()` is allowed; that is how the engine is deferred.
 */
const src = resolve(import.meta.dir, "../..");
const ENGINE = "opencut-wasm";
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx", ""];

function resolveImport({ from, specifier }: { from: string; specifier: string }): string | null {
	if (specifier === ENGINE) return ENGINE;
	let base: string;
	if (specifier.startsWith("@/")) base = join(src, specifier.slice(2));
	else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
	else return null;
	for (const extension of EXTENSIONS) {
		const candidate = base + extension;
		if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
	}
	return null;
}

/** The shortest chain of static imports from `entry` to the engine, or null when there is none. */
export function chainToEngine(entry: string): string[] | null {
	const start = join(src, entry);
	const previous = new Map<string, string | null>([[start, null]]);
	const queue = [start];
	for (let index = 0; index < queue.length; index++) {
		const file = queue[index];
		if (file === ENGINE) break;
		for (const match of readFileSync(file, "utf8").matchAll(STATIC_IMPORT)) {
			const next = resolveImport({ from: file, specifier: match[1] });
			if (next && !previous.has(next)) {
				previous.set(next, file);
				queue.push(next);
			}
		}
	}
	if (!previous.has(ENGINE)) return null;
	const chain: string[] = [];
	for (let node: string | null = ENGINE; node; node = previous.get(node) ?? null) {
		chain.unshift(node === ENGINE ? node : relative(src, node));
	}
	return chain;
}

const SHELLS = [
	"app/layout.tsx",
	"app/page.tsx",
	"app/editor/page.tsx",
	"app/projects/page.tsx",
	"app/privacy/page.tsx",
	"app/roadmap/page.tsx",
	"app/terms/page.tsx",
	"onboarding/host.tsx",
	"components/editor/editor-loading-shell.tsx",
];

describe("V1 first open does not wait for the renderer engine", () => {
	for (const shell of SHELLS) {
		test(`${shell} reaches no engine code through static imports`, () => {
			expect(chainToEngine(shell)).toBeNull();
		});
	}

	test("the check itself finds the engine where it is really imported", () => {
		expect(chainToEngine("app/editor/workspace.tsx")?.at(-1)).toBe(ENGINE);
		expect(chainToEngine("app/projects/projects-view.tsx")?.at(-1)).toBe(ENGINE);
	});
});
