/* eslint-disable opencut/prefer-object-params -- positional tags mirror the XML shape. */

/** Escape a value for use inside a double-quoted XML attribute. */
export function escapeAttr(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

/**
 * One XML element. Attributes keep insertion order and skip undefined values;
 * no children means a self-closing tag. Children are indented one tab deeper
 * than their parent, which nests correctly because each level adds one tab.
 */
export function el(
	name: string,
	attrs: Record<string, string | number | undefined>,
	children?: string[],
): string {
	const attributes = Object.entries(attrs)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => ` ${key}="${escapeAttr(String(value))}"`)
		.join("");

	const open = `<${name}${attributes}`;
	if (children === undefined || children.length === 0) return `${open}/>`;

	const body = children
		.join("\n")
		.split("\n")
		.map((line) => `\t${line}`)
		.join("\n");

	return `${open}>\n${body}\n</${name}>`;
}
