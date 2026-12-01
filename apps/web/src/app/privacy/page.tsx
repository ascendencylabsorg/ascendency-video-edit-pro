import type { Metadata } from "next";
import { BasePage } from "@/app/base-page";
import { Separator } from "@/components/ui/separator";
import { SOCIAL_LINKS } from "@/site/social";

export const metadata: Metadata = {
	title: "Privacy - Ascendency Video Edit Pro",
	description:
		"Ascendency Video Edit Pro runs in your browser. Your media and projects stay on your device: no accounts, no cookies, no tracking.",
};

const linkClass = "text-primary hover:underline";

export default function PrivacyPage() {
	return (
		<BasePage
			title="Privacy"
			description="Your media and projects never leave your device."
		>
			<section className="space-y-3">
				<h2 className="text-xl font-semibold">In short</h2>
				<ul className="text-muted-foreground list-disc space-y-2 pl-5">
					<li>The editor runs entirely in your web browser.</li>
					<li>
						Your videos, audio, images and projects are processed and stored on your own device, in your
						browser&apos;s local storage. They are never uploaded to us.
					</li>
					<li>There are no accounts, no cookies set by us, no analytics and no advertising.</li>
				</ul>
			</section>

			<Separator />

			<section className="space-y-3">
				<h2 className="text-xl font-semibold">What reaches other services</h2>
				<p className="text-muted-foreground">
					The site is static files served by Microsoft Azure. Like any web host, it processes standard connection
					data, such as your IP address and browser type, in order to deliver the pages. We do not use it to identify
					or track you.
				</p>
				<p className="text-muted-foreground">
					A few features load public resources from third parties, which then see your IP address. They never see
					your media.
				</p>
				<ul className="text-muted-foreground list-disc space-y-2 pl-5">
					<li>
						<strong>Fonts for text elements:</strong> when you choose a font, it is loaded from Google Fonts
						(fonts.googleapis.com, fonts.gstatic.com).
					</li>
					<li>
						<strong>Platform logos in guides:</strong> small logos are loaded from Brandfetch (cdn.brandfetch.io).
					</li>
					<li>
						<strong>Automatic captions:</strong> the first time you generate captions, the speech-recognition model is
						downloaded from Hugging Face (huggingface.co). Transcription then runs on your device, and your audio is never
						sent anywhere.
					</li>
					<li>
						<strong>Read aloud:</strong> the first time you use it, the Kokoro voice model and the voice you choose are
						downloaded from Hugging Face (huggingface.co) and kept by your browser. The speech is generated on your
						device, and your script is never sent anywhere.
					</li>
				</ul>
			</section>

			<Separator />

			<section className="space-y-3">
				<h2 className="text-xl font-semibold">Your data, your control</h2>
				<p className="text-muted-foreground">
					Because everything is stored in your browser, you can delete it at any time by deleting your projects in
					the editor or by clearing this site&apos;s data in your browser settings. Clearing browser data also removes
					your projects, so keep exports of anything you need.
				</p>
			</section>

			<Separator />

			<section className="space-y-3">
				<h2 className="text-xl font-semibold">Open source and contact</h2>
				<p className="text-muted-foreground">
					You can check all of the above yourself: the full source code is public on{" "}
					<a href={SOCIAL_LINKS.github} target="_blank" rel="noopener noreferrer" className={linkClass}>
						GitHub
					</a>
					. Questions are welcome in{" "}
					<a href={SOCIAL_LINKS.discussions} target="_blank" rel="noopener noreferrer" className={linkClass}>
						GitHub Discussions
					</a>
					. Please report security issues privately through our{" "}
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
