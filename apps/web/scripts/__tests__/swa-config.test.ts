import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { contentSecurityPolicy, inlineScriptHashes, staticWebAppConfig } from "../swa-config.mjs";

const sha = (s: string) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

describe("inlineScriptHashes", () => {
	test("hashes inline scripts and skips external and empty ones", () => {
		const html = `<script>a()</script><script src="/x.js"></script><script type="module">b()</script><script> </script>`;
		expect(inlineScriptHashes([html])).toEqual([sha("a()"), sha("b()")].sort());
	});

	test("deduplicates across pages", () => {
		expect(inlineScriptHashes(["<script>a()</script>", "<script>a()</script>"])).toEqual([sha("a()")]);
	});
});

describe("contentSecurityPolicy", () => {
	const csp: string = contentSecurityPolicy([sha("a()")]);

	test("denies by default and never allows unsafe-inline or unsafe-eval scripts", () => {
		expect(csp).toContain("default-src 'none'");
		const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src ")) ?? "";
		expect(scriptSrc).not.toContain("'unsafe-inline'");
		expect(scriptSrc).not.toContain("'unsafe-eval'");
		expect(scriptSrc).toContain(sha("a()"));
	});

	test("blocks framing, plugins and foreign form targets", () => {
		for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
			expect(csp).toContain(d);
		}
	});
});

describe("staticWebAppConfig", () => {
	test("sets the hardening headers", () => {
		const headers = staticWebAppConfig([]).globalHeaders;
		expect(headers["Strict-Transport-Security"]).toContain("max-age=63072000");
		expect(headers["X-Frame-Options"]).toBe("DENY");
		expect(headers["X-Content-Type-Options"]).toBe("nosniff");
		expect(headers["Permissions-Policy"]).toContain("camera=()");
		expect(headers["Permissions-Policy"]).toContain("microphone=()");
	});
});
