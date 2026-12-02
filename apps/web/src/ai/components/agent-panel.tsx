"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Section, SectionContent, SectionHeader, SectionTitle } from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { getAgentBridge, useAgentBridgeStore } from "../bridge/agent-bridge";

/** Connect Claude Code, Codex or another MCP agent through the local companion, and review what it proposes. */
export function AgentPanel() {
	const editor = useEditor();
	const bridge = getAgentBridge({ editor });
	const { status, agentName, error, proposal } = useAgentBridgeStore();
	const [code, setCode] = useState("");

	return (
		<Section>
			<SectionHeader>
				<SectionTitle>Agent</SectionTitle>
			</SectionHeader>
			<SectionContent className="flex flex-col gap-3">
				{status === "connected" ? (
					<div className="flex items-center justify-between gap-2">
						<p className="text-sm">
							Connected: <strong>{agentName}</strong>
						</p>
						<Button type="button" size="sm" variant="outline" onClick={() => bridge.disconnect({ reason: "Disconnected in the editor" })}>
							Disconnect
						</Button>
					</div>
				) : (
					<form
						className="flex flex-col gap-2"
						onSubmit={(event) => {
							event.preventDefault();
							bridge.connect({ pairingCode: code });
						}}
					>
						<p className="text-muted-foreground text-xs leading-relaxed">
							Let Claude Code or Codex direct this project. Run the companion on this computer, then enter the pairing code
							it shows. The agent can read the project and propose changes; each one waits for you, and it can never change
							what you protect.
						</p>
						<Label htmlFor="agent-code" className="text-xs">
							Pairing code
						</Label>
						<div className="flex gap-2">
							<Input
								id="agent-code"
								inputMode="numeric"
								autoComplete="one-time-code"
								placeholder="123456"
								value={code}
								onChange={(event) => setCode(event.currentTarget.value)}
								className="font-mono"
							/>
							<Button type="submit" size="sm" disabled={status === "connecting" || code.replace(/\D/g, "").length !== 6}>
								{status === "connecting" ? "Connecting" : "Connect"}
							</Button>
						</div>
					</form>
				)}
				{error && (
					<p role="alert" className="text-destructive text-sm">
						{error}
					</p>
				)}
				{proposal && (
					<div className="border-border flex flex-col gap-3 rounded-md border p-3" aria-live="polite">
						<p className="text-sm font-medium">Proposed by {proposal.agentName}</p>
						{proposal.rationale.length > 0 && (
							<ul className="flex flex-col gap-1 text-sm">
								{proposal.rationale.map((line) => (
									<li key={line}>{line}</li>
								))}
							</ul>
						)}
						<div>
							<p className="text-muted-foreground mb-1 text-xs uppercase tracking-wide">Changes, shown in the viewer now</p>
							<ul className="flex flex-col gap-1 text-sm">
								{proposal.changes.map((change) => (
									<li key={change}>{change}</li>
								))}
							</ul>
						</div>
						<div className="flex gap-2">
							<Button
								type="button"
								className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1"
								onClick={() => bridge.resolveProposal({ accept: true })}
							>
								Accept
							</Button>
							<Button type="button" variant="outline" onClick={() => bridge.resolveProposal({ accept: false })}>
								Discard
							</Button>
						</div>
					</div>
				)}
			</SectionContent>
		</Section>
	);
}
