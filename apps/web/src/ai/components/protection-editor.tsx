"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "@/editor/use-editor";
import {
	ASPECT_LABELS,
	defaultLocksForRole,
	PROTECTION_ASPECTS,
	PROTECTION_ROLES,
	ROLE_LABELS,
	type ProtectionLocks,
	type ProtectionRole,
} from "@/editing/protection";
import type { ElementSummary } from "../context";

const NO_ROLE = "none";

function isProtectionRole(value: string): value is ProtectionRole {
	return (PROTECTION_ROLES as readonly string[]).includes(value);
}

/** Lets a person say what must stay about one element. Only this human path can change protection. */
export function ProtectionEditor({ element }: { element: ElementSummary }) {
	const editor = useEditor();
	const existing = element.protection;
	const [role, setRole] = useState<ProtectionRole | typeof NO_ROLE>(existing?.role ?? NO_ROLE);
	const [locks, setLocks] = useState<ProtectionLocks>(existing?.locks ?? defaultLocksForRole(undefined));

	const save = (protect: boolean) => {
		try {
			editor.editing.setProtection({
				target: { trackId: element.trackId, elementId: element.elementId },
				protection: protect
					? { role: role === NO_ROLE ? undefined : role, locks, setBy: "human", setAt: new Date().toISOString() }
					: null,
				actor: { kind: "human", id: "editor-user" },
			});
			toast.success(protect ? `"${element.name}" is protected` : `Protection removed from "${element.name}"`);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Could not change protection");
		}
	};

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-col gap-1.5">
				<Label htmlFor="protection-role" className="text-xs">
					Role in the film
				</Label>
				<Select
					value={role}
					onValueChange={(value) => {
						const next = isProtectionRole(value) ? value : NO_ROLE;
						setRole(next);
						setLocks(defaultLocksForRole(next === NO_ROLE ? undefined : next));
					}}
				>
					<SelectTrigger id="protection-role" aria-label="Role in the film">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={NO_ROLE}>No particular role</SelectItem>
						{PROTECTION_ROLES.map((candidate) => (
							<SelectItem key={candidate} value={candidate}>
								{ROLE_LABELS[candidate]}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			<fieldset className="flex flex-col gap-2">
				<legend className="text-muted-foreground mb-1 text-xs">Keep exactly as it is</legend>
				{PROTECTION_ASPECTS.map((aspect) => (
					<div key={aspect} className="flex items-center gap-2">
						<Checkbox
							id={`lock-${aspect}`}
							checked={locks[aspect]}
							onCheckedChange={(checked) => setLocks((current) => ({ ...current, [aspect]: checked === true }))}
						/>
						<Label htmlFor={`lock-${aspect}`} className="text-sm font-normal">
							{ASPECT_LABELS[aspect]}
						</Label>
					</div>
				))}
			</fieldset>
			<div className="flex gap-2">
				<Button type="button" size="sm" className="flex-1" onClick={() => save(true)}>
					{existing ? "Update protection" : "Protect"}
				</Button>
				{existing && (
					<Button type="button" size="sm" variant="outline" onClick={() => save(false)}>
						Remove
					</Button>
				)}
			</div>
		</div>
	);
}
