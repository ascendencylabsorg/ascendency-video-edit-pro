/** Origins allowed to connect: the public editor and local development builds. Nothing else. */
export const ALLOWED_ORIGINS = [
	"https://editor.ascendencylabs.org",
	"https://nice-sea-0341c1f0f.4.azurestaticapps.net",
	"http://localhost:<any port>",
	"http://127.0.0.1:<any port>",
] as const;

const EXACT = new Set(["https://editor.ascendencylabs.org", "https://nice-sea-0341c1f0f.4.azurestaticapps.net"]);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;

export function isAllowedOrigin(origin: string | null): boolean {
	if (!origin) return false;
	return EXACT.has(origin) || LOCAL.test(origin);
}
