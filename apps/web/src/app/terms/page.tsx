import type { Metadata } from "next";
import { BasePage } from "@/app/base-page";
import { Separator } from "@/components/ui/separator";
import { SOCIAL_LINKS } from "@/site/social";

export const metadata: Metadata = {
	title: "Terms - Ascendency Video Edit Pro",
	description:
		"Ascendency Video Edit Pro is free, open-source software under the Apache License 2.0, provided as is.",
};

const linkClass = "text-primary hover:underline";

export default function TermsPage() {
	return (
		<BasePage title="Terms" description="Free and open-source software, provided as is.">
			<section className="space-y-3">
				<h2 className="text-xl font-semibold">Free and open source</h2>
				<p className="text-muted-foreground">
					Ascendency Video Edit Pro is free to use. Its source code is licensed under the{" "}
					<a
						href={`${SOCIAL_LINKS.github}/blob/main/LICENSE`}
						target="_blank"
						rel="noopener noreferrer"
						className={linkClass}
					>
						Apache License 2.0
					</a>
					, which sets out your rights to use, copy, modify and distribute it. It includes software from other
					open-source projects, credited in the{" "}
					<a
						href={`${SOCIAL_LINKS.github}/blob/main/NOTICE`}
						target="_blank"
						rel="noopener noreferrer"
						className={linkClass}
					>
						NOTICE
					</a>{" "}
					file.
				</p>
			</section>

			<Separator />

			<section className="space-y-3">
				<h2 className="text-xl font-semibold">Your content</h2>
				<p className="text-muted-foreground">
					Everything you create and import belongs to you. It stays on your device and we never receive it. You are
					responsible for having the rights to the media you edit and publish.
				</p>
			</section>

			<Separator />

			<section className="space-y-3">
				<h2 className="text-xl font-semibold">No warranty</h2>
				<p className="text-muted-foreground">
					The software is an early preview and is provided &quot;as is&quot;, without warranties or conditions of any
					kind, as described in the licence. Keep your own copies of important media and exports: projects stored
					in your browser can be lost if browser data is cleared.
				</p>
			</section>

			<Separator />

			<section className="space-y-3">
				<h2 className="text-xl font-semibold">Fair use of the site</h2>
				<p className="text-muted-foreground">
					Please don&apos;t attempt to disrupt the site or its hosting, or use it to break the law. Found a security
					problem? Report it privately through our{" "}
					<a href={SOCIAL_LINKS.security} target="_blank" rel="noopener noreferrer" className={linkClass}>
						security advisory form
					</a>
					.
				</p>
			</section>

			<Separator />

			<p className="text-muted-foreground text-sm">Last updated: 1 December 2026</p>
		</BasePage>
	);
}
