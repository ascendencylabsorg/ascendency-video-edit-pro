/** Public URL of the deployed site, set at build time. Falls back to local development. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const SITE_INFO = {
	title: "Ascendency Video Edit Pro",
	description:
		"A free, open-source video editor that you and your AI can both drive. It runs in your browser, and your media never leaves your device.",
	url: SITE_URL,
	favicon: "/favicon.ico",
};

export const DEFAULT_LOGO_URL = "/logos/ascendency/mark.svg";

/** Who makes this software, said on every screen (Chris, 1 Dec 2026: "advertising the business"). */
export const MAKER = {
	name: "Ascendency Labs",
	product: "Ascendency Video Edit Pro",
	tagline: "Free and open-source, made by Ascendency Labs",
	url: "https://github.com/ascendencylabsorg",
	/** What else we make, said in the welcome and in What to do. */
	otherProducts: ["Ascendency Mail"],
} as const;
