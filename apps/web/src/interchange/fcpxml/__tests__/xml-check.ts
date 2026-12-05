export interface XmlElement {
	name: string;
	attributes: Record<string, string>;
	children: XmlElement[];
}

export interface XmlCheck {
	/** Every element in document order (open and self-closing tags). */
	names: string[];
	elements: XmlElement[];
	root: XmlElement;
}

const TAG = /<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g;
const ATTRIBUTE = /(\w[\w-]*)="([^"]*)"/g;

/**
 * Tokenise `<name ...>`, `</name>` and `<name .../>`, assert the tags nest, and
 * return the tree. `<?xml ...?>` and `<!DOCTYPE ...>` never match because they
 * do not start with a letter.
 */
export function checkXml(xml: string): XmlCheck {
	const roots: XmlElement[] = [];
	const stack: XmlElement[] = [];
	const names: string[] = [];
	const elements: XmlElement[] = [];

	for (const match of xml.matchAll(TAG)) {
		const closing = match[1] === "/";
		const name = match[2];
		if (name === undefined) throw new Error("tag without a name");

		if (closing) {
			const open = stack.pop();
			if (!open) throw new Error(`unexpected closing </${name}>`);
			if (open.name !== name) {
				throw new Error(`expected </${open.name}> but found </${name}>`);
			}
			continue;
		}

		const attributes: Record<string, string> = {};
		for (const attribute of (match[3] ?? "").matchAll(ATTRIBUTE)) {
			const key = attribute[1];
			const value = attribute[2];
			if (key === undefined || value === undefined) continue;
			attributes[key] = value;
		}

		const element: XmlElement = { name, attributes, children: [] };
		const parent = stack[stack.length - 1];
		if (parent) parent.children.push(element);
		else roots.push(element);

		names.push(name);
		elements.push(element);

		if (match[4] !== "/") stack.push(element);
	}

	const unclosed = stack[stack.length - 1];
	if (unclosed) throw new Error(`unclosed <${unclosed.name}>`);

	const root = roots[0];
	if (root === undefined) throw new Error("no root element");
	if (roots.length !== 1) {
		throw new Error(`expected one root element, got ${roots.length}`);
	}

	return { names, elements, root };
}
