"use client";

import { Button } from "@/components/ui/button";
import type { ParamValues } from "@/params";
import {
	RELIGHT_PRESET_KEYS,
	mergeRelightPreset,
	type RelightPresetKey,
} from "@/effects/definitions/relight";

/**
 * Six one-click lighting setups at the top of the Relight parameters. A tile
 * writes every parameter in a single commit, so one undo puts the whole look back.
 */
export function RelightPresets({
	params,
	onSelect,
}: {
	params: ParamValues;
	onSelect: (params: ParamValues) => void;
}) {
	const select = ({ preset }: { preset: RelightPresetKey }) => {
		onSelect(mergeRelightPreset({ params, preset }));
	};

	return (
		<div className="flex flex-col gap-2 px-4">
			<span className="text-xs text-muted-foreground">Presets</span>
			<div className="grid grid-cols-3 gap-2">
				{RELIGHT_PRESET_KEYS.map((preset) => (
					<Button
						key={preset}
						variant="outline"
						size="sm"
						className="capitalize"
						onClick={() => select({ preset })}
					>
						{preset}
					</Button>
				))}
			</div>
		</div>
	);
}
