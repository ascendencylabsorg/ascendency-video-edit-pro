const PRINCIPLES = [
	{
		timecode: "00:00",
		title: "Private by design",
		body: "There is no server behind the editor and no account to create. Your media is read by your browser, your projects are stored in your browser, and nothing is uploaded. The site carries no analytics.",
	},
	{
		timecode: "00:01",
		title: "A real timeline",
		body: "Import video, audio and images. Arrange them on several tracks, split and trim, add titles, and export an MP4 in the same session.",
	},
	{
		timecode: "00:02",
		title: "Open, and staying open",
		body: "Licensed under Apache-2.0 and built in public on GitHub. Every change is reviewed, passes automated security and quality checks, and is signed off by its author.",
	},
] as const;

export function Principles() {
	return (
		<section
			aria-labelledby="principles-heading"
			className="mx-auto w-full max-w-[1320px] px-[clamp(1rem,0.5rem+2.5vw,3rem)] py-[clamp(4rem,3rem+5vw,9rem)]"
		>
			<div className="grid gap-12 lg:grid-cols-12">
				<div className="lg:col-span-4">
					<p className="text-muted-foreground font-mono text-xs tracking-[0.16em] uppercase">
						What it does today
					</p>
					<h2
						id="principles-heading"
						className="font-display mt-4 text-[clamp(2rem,1.5rem+2.2vw,3rem)] leading-[1.08] tracking-tight"
					>
						Built to be trusted with your footage.
					</h2>
				</div>

				<ol className="border-border border-t lg:col-span-8">
					{PRINCIPLES.map((item) => (
						<li
							key={item.timecode}
							className="border-border grid gap-3 border-b py-8 sm:grid-cols-[7rem_1fr] sm:gap-8"
						>
							<span className="text-primary font-mono text-sm">
								{item.timecode}
							</span>
							<div>
								<h3 className="font-display text-[1.75rem] leading-tight">
									{item.title}
								</h3>
								<p className="text-ink-2 mt-3 max-w-[60ch] text-base leading-[1.6]">
									{item.body}
								</p>
							</div>
						</li>
					))}
				</ol>
			</div>
		</section>
	);
}
