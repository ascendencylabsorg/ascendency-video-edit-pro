import type { SceneTracks } from "@/timeline/types";

/**
 * Content-addressed revisions. A revision ID is a fingerprint of the editorial state itself, so any change by a
 * person or an agent produces a new ID without a counter that could drift, and undoing back to an earlier state
 * returns that state's ID. Runtime-only objects (decoded audio buffers) are excluded.
 */

const RUNTIME_ONLY_KEYS = new Set(["buffer"]);
const FNV_OFFSET = BigInt("0xcbf29ce484222325");
const FNV_PRIME = BigInt("0x100000001b3");
const MASK_64 = BigInt("0xffffffffffffffff");

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function canonicalize(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonicalize);
	if (isPlainRecord(value)) {
		const record = value;
		const sorted: Record<string, unknown> = {};
		for (const key of Object.keys(record).sort()) {
			if (RUNTIME_ONLY_KEYS.has(key) || record[key] === undefined) continue;
			sorted[key] = canonicalize(record[key]);
		}
		return sorted;
	}
	if (typeof value === "number" && !Number.isFinite(value)) return String(value);
	return value;
}

/** Stable JSON: object keys sorted, runtime-only fields and undefined values removed. */
export function canonicalJson(value: unknown): string {
	return JSON.stringify(canonicalize(value));
}

/** 64-bit FNV-1a over UTF-8 bytes, as 16 hex characters. Fast, synchronous and deterministic across browsers. */
export function fingerprint(text: string): string {
	let hash = FNV_OFFSET;
	for (const byte of new TextEncoder().encode(text)) {
		hash ^= BigInt(byte);
		hash = (hash * FNV_PRIME) & MASK_64;
	}
	return hash.toString(16).padStart(16, "0");
}

export function revisionOf({ tracks }: { tracks: SceneTracks }): string {
	return `rev_${fingerprint(canonicalJson(tracks))}`;
}
