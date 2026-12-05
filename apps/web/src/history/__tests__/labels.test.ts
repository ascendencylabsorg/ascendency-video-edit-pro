import { expect, test } from "bun:test";
import {
	BatchCommand,
	Command,
	type CommandResult,
	DeleteElementsCommand,
	DuplicateElementsCommand,
	InsertElementCommand,
	SplitElementsCommand,
} from "@/commands";
import { mediaTimeFromSeconds } from "@/wasm";
import { labelFor } from "@/history/labels";

const tick = (seconds: number) => mediaTimeFromSeconds({ seconds });

class UnknownCommand extends Command {
	execute(): CommandResult | undefined {
		return undefined;
	}
}

test("labels a split command", () => {
	expect(
		labelFor({
			command: new SplitElementsCommand({
				elements: [{ trackId: "main", elementId: "b" }],
				splitTime: tick(6),
			}),
		}),
	).toBe("Split clip");
});

test("labels a delete command", () => {
	expect(
		labelFor({
			command: new DeleteElementsCommand({
				elements: [{ trackId: "main", elementId: "b" }],
			}),
		}),
	).toBe("Delete");
});

test("labels a duplicate command", () => {
	expect(
		labelFor({
			command: new DuplicateElementsCommand({
				elements: [{ trackId: "main", elementId: "b" }],
			}),
		}),
	).toBe("Duplicate");
});

test("labels an insert command", () => {
	expect(
		labelFor({
			command: new InsertElementCommand({
				element: {
					type: "video",
					name: "New clip",
					mediaId: "media_new",
					startTime: tick(0),
					duration: tick(2),
					trimStart: tick(0),
					trimEnd: tick(0),
					params: { opacity: 1, volume: 0 },
				},
				placement: { mode: "auto", trackType: "video" },
			}),
		}),
	).toBe("Add clip");
});

test("falls back to Edit for a command it has no label for", () => {
	expect(labelFor({ command: new UnknownCommand() })).toBe("Edit");
});

test("labels a batch like the first command in it", () => {
	expect(
		labelFor({
			command: new BatchCommand([
				new DeleteElementsCommand({
					elements: [{ trackId: "main", elementId: "b" }],
				}),
			]),
		}),
	).toBe("Delete");
});
