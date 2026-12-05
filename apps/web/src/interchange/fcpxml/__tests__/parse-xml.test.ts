import { describe, expect, test } from "bun:test";
import { type XmlElement, parseXml } from "../parse-xml";

function expectRoot(text: string): XmlElement {
	const result = parseXml(text);
	if (!result.ok) throw new Error(`expected a parse, got: ${result.error}`);
	return result.root;
}

function expectError(text: string): string {
	const result = parseXml(text);
	if (result.ok) throw new Error("expected the parse to fail");
	return result.error;
}

describe("parseXml structure", () => {
	test("reads nested elements and both attribute quote styles", () => {
		const root = expectRoot(
			`<fcpxml version="1.10"><library name='Launch'><event name="E"/></library></fcpxml>`,
		);

		expect(root.name).toBe("fcpxml");
		expect(root.attributes).toEqual({ version: "1.10" });
		expect(root.children).toHaveLength(1);

		const library = root.children[0];
		expect(library?.name).toBe("library");
		expect(library?.attributes).toEqual({ name: "Launch" });
		expect(library?.children[0]).toEqual({
			name: "event",
			attributes: { name: "E" },
			children: [],
		});
	});

	test("keeps an element with no attributes and no children", () => {
		expect(expectRoot("<spine/>")).toEqual({
			name: "spine",
			attributes: {},
			children: [],
		});
	});

	test("ignores text content and CDATA", () => {
		const root = expectRoot(
			"<gap>some text <asset-clip/> <![CDATA[ raw <not a tag> ]]>tail</gap>",
		);

		expect(root.children.map((child) => child.name)).toEqual(["asset-clip"]);
	});

	test("skips the header, comments and processing instructions", () => {
		const root = expectRoot(
			[
				'<?xml version="1.0" encoding="UTF-8"?>',
				"<!-- an export note -->",
				'<?some-instruction value="1"?>',
				'<fcpxml version="1.10"><!-- inside --><library/></fcpxml>',
			].join("\n"),
		);

		expect(root.name).toBe("fcpxml");
		expect(root.children.map((child) => child.name)).toEqual(["library"]);
	});

	test("skips a DOCTYPE without an internal subset", () => {
		expect(expectRoot("<!DOCTYPE fcpxml>\n<fcpxml/>").name).toBe("fcpxml");
	});

	test("rejects mismatched and unclosed tags", () => {
		expect(expectError("<a><b></a></b>")).toBe("This file is not valid XML.");
		expect(expectError("<a><b></b>")).toBe("This file is not valid XML.");
		expect(expectError("<a>")).toBe("This file is not valid XML.");
		expect(expectError("just text")).toBe("This file is not valid XML.");
	});

	test("rejects a 65 deep tree", () => {
		const depth = 65;
		const text = `${"<a>".repeat(depth)}${"</a>".repeat(depth)}`;

		expect(parseXml(text)).toEqual({
			ok: false,
			error: "Timeline is too large to import.",
		});
	});

	test("accepts a tree at the depth limit", () => {
		const depth = 64;
		const text = `${"<a>".repeat(depth)}${"</a>".repeat(depth)}`;

		expect(parseXml(text).ok).toBe(true);
	});

	test("rejects a 60 MB document", () => {
		expect(parseXml("a".repeat(60_000_000))).toEqual({
			ok: false,
			error: "File is too large to import.",
		});
	});
});

describe("parseXml entities", () => {
	test("decodes the five predefined entities and numeric references", () => {
		const root = expectRoot(
			`<a name="&amp;&lt;&gt;&quot;&apos;" other="&#38;&#x26;"/>`,
		);

		expect(root.attributes.name).toBe(`&<>"'`);
		expect(root.attributes.other).toBe("&&");
	});

	test("rejects an unknown entity", () => {
		expect(expectError(`<a name="&foo;"/>`)).toBe(
			"This file is not valid XML.",
		);
		expect(expectError(`<a name="&nbsp;"/>`)).toBe(
			"This file is not valid XML.",
		);
	});

	test("rejects a bare ampersand and an empty reference", () => {
		expect(expectError(`<a name="a & b"/>`)).toBe(
			"This file is not valid XML.",
		);
		expect(expectError(`<a name="&#;"/>`)).toBe("This file is not valid XML.");
	});
});

describe("parseXml DTD rejection", () => {
	test("rejects an internal subset", () => {
		expect(expectError(`<!DOCTYPE fcpxml [<!ENTITY x 'y'>]><fcpxml/>`)).toBe(
			"This file uses XML features we do not accept.",
		);
	});

	test("never expands an entity even when one is declared", () => {
		const result = parseXml(
			`<!DOCTYPE fcpxml [<!ENTITY x "y">]><fcpxml name="&x;"/>`,
		);

		expect(result.ok).toBe(false);
	});
});

test("attribute maps have no prototype, so inherited names read as undefined", () => {
	const result = parseXml('<a __proto__="x" id="1"/>');
	expect(result.ok).toBe(true);
	if (!result.ok) return;
	expect(result.root.attributes.constructor).toBeUndefined();
	expect(result.root.attributes.toString).toBeUndefined();
	expect(result.root.attributes.id).toBe("1");
	expect(Object.getPrototypeOf(result.root.attributes)).toBeNull();
});
