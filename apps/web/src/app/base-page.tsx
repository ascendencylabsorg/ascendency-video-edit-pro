import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { cn } from "@/utils/ui";

interface BasePageProps {
	children: React.ReactNode;
	className?: string;
	mainClassName?: string;
	maxWidth?: "3xl" | "6xl" | "full";
	title?: string;
	description?: React.ReactNode;
	action?: React.ReactNode;
}

export function BasePage({
	children,
	className = "",
	mainClassName = "",
	maxWidth = "3xl",
	title,
	description,
	action,
}: BasePageProps) {
	const maxWidthClass = {
		"3xl": "max-w-3xl",
		"6xl": "max-w-6xl",
		full: "max-w-full",
	}[maxWidth];

	return (
		<section className={cn("bg-background min-h-screen", className)}>
			<Header />
			<main
				className={cn(
					"relative container mx-auto flex flex-col gap-12 px-6 pt-12 pb-24 md:pt-24",
					maxWidthClass,
					mainClassName,
				)}
			>
				{title && description && (
					<div className="flex flex-col gap-6">
						<h1 className="font-display text-[clamp(2.5rem,1.6rem+3.8vw,4.5rem)] leading-[1.04] tracking-tight">
							{title}
						</h1>
						<p className="text-ink-2 max-w-2xl text-lg leading-[1.6]">
							{description}
						</p>
						{action}
					</div>
				)}
				{children}
			</main>
			<Footer />
		</section>
	);
}
