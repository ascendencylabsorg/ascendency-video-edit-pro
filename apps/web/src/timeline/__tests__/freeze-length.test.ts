import { expect, test } from "bun:test";
import {
	DEFAULT_FREEZE_SECONDS,
	FREEZE_LENGTH_SECONDS,
	type FreezeStorage,
	freezeTicksFor,
	loadFreezeSeconds,
	saveFreezeSeconds,
} from "@/timeline/freeze-frame";

const STORAGE_KEY = "vep.freeze-seconds.v1";

function memoryStorage({
	initial,
}: {
	initial?: Record<string, string>;
} = {}): { storage: FreezeStorage; saved: Map<string, string> } {
	const saved = new Map<string, string>(Object.entries(initial ?? {}));
	const storage: FreezeStorage = {
		getItem: (key) => saved.get(key) ?? null,
		// eslint-disable-next-line opencut/prefer-object-params -- mirrors the Storage.setItem(key, value) signature.
		setItem: (key, value) => {
			saved.set(key, value);
		},
	};
	return { storage, saved };
}

test("the picker offers 1, 2, 3 and 5 seconds and starts on 3", () => {
	expect(FREEZE_LENGTH_SECONDS).toEqual([1, 2, 3, 5]);
	expect(DEFAULT_FREEZE_SECONDS).toBe(3);
});

test("every length the picker offers becomes that many seconds of ticks", () => {
	expect(freezeTicksFor({ seconds: 1 })).toBe(120_000);
	expect(freezeTicksFor({ seconds: 2 })).toBe(240_000);
	expect(freezeTicksFor({ seconds: 3 })).toBe(360_000);
	expect(freezeTicksFor({ seconds: 5 })).toBe(600_000);
});

test("a length the picker does not offer falls back to the 3 s still", () => {
	expect(freezeTicksFor({ seconds: 4 })).toBe(360_000);
	expect(freezeTicksFor({ seconds: 0 })).toBe(360_000);
});

test("nothing saved reads as 3 s, and a saved pick is read back", () => {
	const { storage, saved } = memoryStorage();

	expect(loadFreezeSeconds({ storage })).toBe(3);

	saveFreezeSeconds({ seconds: 5, storage });

	expect(saved.get(STORAGE_KEY)).toBe("5");
	expect(loadFreezeSeconds({ storage })).toBe(5);
});

test("a stored value the picker does not offer reads as 3 s", () => {
	const { storage } = memoryStorage({
		initial: { [STORAGE_KEY]: "7" },
	});

	expect(loadFreezeSeconds({ storage })).toBe(3);
});

test("a storage that throws on read still reads as 3 s", () => {
	const storage: FreezeStorage = {
		getItem: () => {
			throw new Error("storage is blocked");
		},
		setItem: () => {},
	};

	expect(loadFreezeSeconds({ storage })).toBe(3);
});

test("a storage that throws on write leaves the picker working", () => {
	const storage: FreezeStorage = {
		getItem: () => null,
		setItem: () => {
			throw new Error("storage is full");
		},
	};

	expect(() => saveFreezeSeconds({ seconds: 2, storage })).not.toThrow();
});
