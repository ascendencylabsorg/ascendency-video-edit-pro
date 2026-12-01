import { SITE_URL } from "@/site/brand";
import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const PAGES: ReadonlyArray<{
	path: string;
	changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
	priority: number;
}> = [
	{ path: "", changeFrequency: "weekly", priority: 1 },
	{ path: "/roadmap", changeFrequency: "weekly", priority: 0.8 },
	{ path: "/privacy", changeFrequency: "monthly", priority: 0.5 },
	{ path: "/terms", changeFrequency: "monthly", priority: 0.5 },
];

export default function sitemap(): MetadataRoute.Sitemap {
	const lastModified = new Date();
	return PAGES.map(({ path, changeFrequency, priority }) => ({
		url: `${SITE_URL}${path}`,
		lastModified,
		changeFrequency,
		priority,
	}));
}
