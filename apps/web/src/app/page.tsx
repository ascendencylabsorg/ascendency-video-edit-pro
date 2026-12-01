import type { Metadata } from "next";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { Hero } from "@/components/landing/hero";
import { Principles } from "@/components/landing/principles";
import { InDevelopment } from "@/components/landing/in-development";
import { ClosingCall } from "@/components/landing/closing-call";
import { SITE_URL } from "@/site/brand";

export const metadata: Metadata = {
	alternates: {
		canonical: SITE_URL,
	},
};

export default function Home() {
	return (
		<>
			<Header />
			<main>
				<Hero />
				<Principles />
				<InDevelopment />
				<ClosingCall />
			</main>
			<Footer />
		</>
	);
}
