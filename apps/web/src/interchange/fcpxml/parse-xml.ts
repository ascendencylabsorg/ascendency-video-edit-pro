/* eslint-disable opencut/prefer-object-params -- positional parsing mirrors the XML text. */

/**
 * A deliberately small XML reader for FCPXML: elements, attributes, nesting.
 * No text content (FCPXML timing lives in attributes), no entity expansion,
 * no DTD, no external anything. Iterative so a hostile file cannot blow the
 * stack, and every limit is a hard stop rather than a truncation.
 */
export interface XmlElement {
	name: string;
	attributes: Record<string, string>;
	children: XmlElement[];
}

export type ParseXmlResult =
	{ ok: true; root: XmlElement } | { ok: false; error: string };

const MAX_TEXT_LENGTH = 50_000_000;
const MAX_DEPTH = 64;
const MAX_ELEMENTS = 200_000;

const INVALID = "This file is not valid XML.";
const TOO_LARGE = "Timeline is too large to import.";

function invalid(): ParseXmlResult {
	return { ok: false, error: INVALID };
}

function codePoint(value: number): string | undefined {
	if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) {
		return undefined;
	}
	try {
		return String.fromCodePoint(value);
	} catch {
		return undefined;
	}
}

/** Only the five predefined entities and numeric references, ever. */
function decodeEntity(body: string): string | undefined {
	switch (body) {
		case "amp":
			return "&";
		case "lt":
			return "<";
		case "gt":
			return ">";
		case "quot":
			return '"';
		case "apos":
			return "'";
		default:
			break;
	}

	if (body.startsWith("#x") || body.startsWith("#X")) {
		const hex = body.slice(2);
		if (!/^[0-9A-Fa-f]+$/.test(hex)) return undefined;
		return codePoint(Number.parseInt(hex, 16));
	}
	if (body.startsWith("#")) {
		const digits = body.slice(1);
		if (!/^[0-9]+$/.test(digits)) return undefined;
		return codePoint(Number.parseInt(digits, 10));
	}
	return undefined;
}

/** Attribute text -> decoded value; undefined when an entity is not allowed. */
function decodeEntities(raw: string): string | undefined {
	let out = "";
	let index = 0;

	while (index < raw.length) {
		const amp = raw.indexOf("&", index);
		if (amp === -1) {
			out += raw.slice(index);
			return out;
		}
		out += raw.slice(index, amp);
		const semi = raw.indexOf(";", amp + 1);
		if (semi === -1) return undefined;
		const decoded = decodeEntity(raw.slice(amp + 1, semi));
		if (decoded === undefined) return undefined;
		out += decoded;
		index = semi + 1;
	}

	return out;
}

function isNameStart(character: string): boolean {
	return /[A-Za-z_]/.test(character);
}

function isNameChar(character: string): boolean {
	return /[A-Za-z0-9_.:-]/.test(character);
}

function isSpace(character: string): boolean {
	return /\s/.test(character);
}

interface OpenTag {
	name: string;
	attributes: Record<string, string>;
	selfClosing: boolean;
	/** Index just past the closing `>`. */
	end: number;
}

/** Reads one `<name ...>` / `<name ... />` starting at `from` (the `<`). */
function readOpenTag(text: string, from: number): OpenTag | undefined {
	let index = from + 1;
	const nameStart = index;
	while (index < text.length && isNameChar(text[index] as string)) index++;
	const name = text.slice(nameStart, index);
	const first = name[0];
	if (name.length === 0 || first === undefined || !isNameStart(first)) {
		return undefined;
	}

	// No prototype: a lookup like attributes.constructor must be undefined.
	const attributes: Record<string, string> = Object.create(null);
	while (index < text.length) {
		while (index < text.length && isSpace(text[index] as string)) index++;
		if (index >= text.length) return undefined;

		const character = text[index] as string;
		if (character === ">") {
			return { name, attributes, selfClosing: false, end: index + 1 };
		}
		if (character === "/") {
			if (text[index + 1] !== ">") return undefined;
			return { name, attributes, selfClosing: true, end: index + 2 };
		}

		const keyStart = index;
		while (index < text.length) {
			const keyChar = text[index] as string;
			if (isSpace(keyChar) || keyChar === "=" || keyChar === "/") break;
			index++;
		}
		const key = text.slice(keyStart, index);
		if (key.length === 0) return undefined;

		while (index < text.length && isSpace(text[index] as string)) index++;
		if (text[index] !== "=") return undefined;
		index++;
		while (index < text.length && isSpace(text[index] as string)) index++;

		const quote = text[index];
		if (quote !== '"' && quote !== "'") return undefined;
		index++;
		const valueStart = index;
		const close = text.indexOf(quote, index);
		if (close === -1) return undefined;
		const rawValue = text.slice(valueStart, close);
		if (rawValue.includes("<")) return undefined;
		const value = decodeEntities(rawValue);
		if (value === undefined) return undefined;
		attributes[key] = value;
		index = close + 1;
	}

	return undefined;
}

/**
 * Parse an FCPXML document into its element tree. Returns an error string for
 * anything a browser DOM parser would reject, for files over the import caps,
 * and for any file that asks for entity expansion.
 */
export function parseXml(text: string): ParseXmlResult {
	if (text.length > MAX_TEXT_LENGTH) {
		return { ok: false, error: "File is too large to import." };
	}

	const stack: XmlElement[] = [];
	let root: XmlElement | undefined;
	let elements = 0;
	let index = 0;

	while (index < text.length) {
		const open = text.indexOf("<", index);
		if (open === -1) break;
		index = open;

		if (text.startsWith("<!--", index)) {
			const end = text.indexOf("-->", index + 4);
			if (end === -1) return invalid();
			index = end + 3;
			continue;
		}

		if (text.startsWith("<![CDATA[", index)) {
			const end = text.indexOf("]]>", index + 9);
			if (end === -1) return invalid();
			index = end + 3;
			continue;
		}

		if (text.startsWith("<?", index)) {
			const end = text.indexOf("?>", index + 2);
			if (end === -1) return invalid();
			index = end + 2;
			continue;
		}

		if (text.startsWith("<!DOCTYPE", index)) {
			let scan = index + "<!DOCTYPE".length;
			while (scan < text.length) {
				const character = text[scan];
				if (character === "[" || character === ">") break;
				scan++;
			}
			if (scan >= text.length) return invalid();
			if (text[scan] === "[") {
				return {
					ok: false,
					error: "This file uses XML features we do not accept.",
				};
			}
			index = scan + 1;
			continue;
		}

		if (text.startsWith("<!", index)) return invalid();

		if (text[index + 1] === "/") {
			let scan = index + 2;
			const nameStart = scan;
			while (scan < text.length && isNameChar(text[scan] as string)) scan++;
			const name = text.slice(nameStart, scan);
			while (scan < text.length && isSpace(text[scan] as string)) scan++;
			if (text[scan] !== ">") return invalid();
			const parent = stack.pop();
			if (parent === undefined || parent.name !== name) return invalid();
			index = scan + 1;
			continue;
		}

		const tag = readOpenTag(text, index);
		if (tag === undefined) return invalid();

		elements++;
		if (elements > MAX_ELEMENTS) {
			return { ok: false, error: TOO_LARGE };
		}

		const element: XmlElement = {
			name: tag.name,
			attributes: tag.attributes,
			children: [],
		};

		const parent = stack[stack.length - 1];
		if (parent !== undefined) {
			parent.children.push(element);
		} else if (root === undefined) {
			root = element;
		} else {
			return invalid();
		}

		if (!tag.selfClosing) {
			stack.push(element);
			if (stack.length > MAX_DEPTH) {
				return { ok: false, error: TOO_LARGE };
			}
		}

		index = tag.end;
	}

	if (stack.length > 0) return invalid();
	if (root === undefined) return invalid();

	return { ok: true, root };
}
