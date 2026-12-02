"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/ui";

const REPO_URL = "https://github.com/ascendencylabsorg/ascendency-video-edit-pro";
const SERVER_NAME = "ascendency-editor";

/** Shell commands for the one-time setup, run from a terminal on this computer. */
export const AGENT_SETUP_COMMANDS = {
	getCompanion: `git clone ${REPO_URL}.git && cd ascendency-video-edit-pro && bun install`,
	claudeCode: `claude mcp add --scope user ${SERVER_NAME} -- "$(command -v bun)" "$PWD/packages/companion/src/main.ts"`,
	codex: `codex mcp add ${SERVER_NAME} -- "$(command -v bun)" "$PWD/packages/companion/src/main.ts"`,
} as const;

export const AGENT_CONNECT_PROMPT = "Connect to my video editor and tell me the pairing code.";

type AgentApp = "claudeCode" | "codex";
const APPS: { id: AgentApp; label: string }[] = [
	{ id: "claudeCode", label: "Claude Code" },
	{ id: "codex", label: "Codex" },
];

/**
 * How to connect an agent, step by step, before the pairing code box: where the companion comes from, the one-time
 * command for Claude Code or Codex, what to say to it, and where the code goes. Without these steps the panel only
 * asked for a code without saying where it comes from (Chris, 2 Dec 2026).
 */
export function AgentSetupSteps() {
	const [app, setApp] = useState<AgentApp>("claudeCode");
	const appLabel = APPS.find((option) => option.id === app)?.label ?? "your agent";

	return (
		<div className="flex flex-col gap-3 text-xs leading-relaxed">
			<p className="text-muted-foreground">
				Let Claude Code or Codex direct this project. It reads the project and proposes changes; each one waits for you
				to accept, and it can never change what you protect. Your video never leaves this computer.
			</p>
			<div role="radiogroup" aria-label="Which agent do you use?" className="border-border flex rounded-md border p-0.5">
				{APPS.map((option) => (
					<button
						key={option.id}
						type="button"
						role="radio"
						aria-checked={app === option.id}
						onClick={() => setApp(option.id)}
						className={cn(
							"flex-1 rounded-sm px-2 py-1 text-xs transition-colors",
							app === option.id ? "bg-accent text-foreground font-medium" : "text-muted-foreground hover:text-foreground",
						)}
					>
						{option.label}
					</button>
				))}
			</div>
			<ol className="flex flex-col gap-3">
				<Step number={1} title="Get the companion (once)">
					<p className="text-muted-foreground">
						In a terminal on this computer. You need{" "}
						<a href="https://bun.sh" target="_blank" rel="noopener noreferrer" className="text-foreground underline">
							Bun
						</a>{" "}
						and git.
					</p>
					<CommandLine command={AGENT_SETUP_COMMANDS.getCompanion} />
				</Step>
				<Step number={2} title={`Add it to ${appLabel} (once)`}>
					<p className="text-muted-foreground">In the same folder:</p>
					<CommandLine command={AGENT_SETUP_COMMANDS[app]} />
				</Step>
				<Step number={3} title={`Ask ${appLabel} for a code`}>
					<p className="text-muted-foreground">Start a new {appLabel} session and say:</p>
					<CommandLine command={AGENT_CONNECT_PROMPT} quoted />
					<p className="text-muted-foreground">It replies with a 6-digit pairing code. A code works for 10 minutes.</p>
				</Step>
				<Step number={4} title="Enter the code below and press Connect">
					<p className="text-muted-foreground">
						Your browser may ask whether this site may reach apps on this device. Choose <strong className="text-foreground">Allow</strong>:
						it only connects to the companion on this computer.
					</p>
					<p className="text-muted-foreground">Then tell {appLabel} what to change. Each change appears here to accept or discard.</p>
				</Step>
			</ol>
		</div>
	);
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
	return (
		<li className="flex gap-2.5">
			<span
				aria-hidden
				className="border-primary/50 text-primary mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-[0.65rem]"
			>
				{number}
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-1.5">
				<p className="text-foreground font-medium">
					<span className="sr-only">Step {number}: </span>
					{title}
				</p>
				{children}
			</div>
		</li>
	);
}

function CommandLine({ command, quoted = false }: { command: string; quoted?: boolean }) {
	const [copied, setCopied] = useState(false);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(command);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			setCopied(false);
		}
	};
	return (
		<div className="bg-background border-border flex items-start gap-1 rounded-md border">
			<code className={cn("min-w-0 flex-1 px-2 py-1.5 font-mono text-[0.68rem] break-all select-all", quoted && "italic")}>
				{quoted ? `“${command}”` : command}
			</code>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				className="size-7 shrink-0"
				onClick={() => void copy()}
				aria-label={copied ? "Copied" : "Copy"}
			>
				{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
			</Button>
		</div>
	);
}
