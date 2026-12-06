"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { ApplyMotionCommand } from "@/commands/timeline/element/apply-motion";
import { ClearMotionCommand } from "@/commands/timeline/element/clear-motion";
import { BatchCommand } from "@/commands";
import { hasMotion, motionElementIds } from "@/motion/clear";
import { findTrackInSceneTracks } from "@/timeline/track-element-update";
import {
	COMBO_PRESETS,
	COMBO_SCOPES,
	DEFAULT_MOTION_SECONDS,
	KEN_BURNS_PRESETS,
	KEN_BURNS_SCOPES,
	KEN_BURNS_STRENGTHS,
	LOOP_PRESETS,
	LOOP_SCOPES,
	LOOP_SPEEDS,
	MOTION_LENGTH_SECONDS,
	MOTION_PRESETS,
	MOTION_SCOPES,
	formatMotionSeconds,
	kenBurnsImageIds,
	loopPeriodTicks,
	motionLengthHint,
	motionTicksForLength,
	planCombo,
	planKenBurns,
	planLoop,
	planMotion,
} from "@/motion";
import type {
	ComboPresetId,
	ComboScopeId,
	KenBurnsPresetId,
	KenBurnsScopeId,
	KenBurnsStrengthId,
	LoopPresetId,
	LoopScopeId,
	LoopSpeedId,
	MotionPhase,
	MotionPresetId,
	MotionScopeId,
} from "@/motion";
import { restingValuesOf } from "@/motion/resting-values";
import { isVisualElement } from "@/timeline/element-utils";
import type { VisualElement } from "@/timeline";

export function AnimationsTab({
	element,
	trackId,
}: {
	element: VisualElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [loopSpeed, setLoopSpeed] = useState<LoopSpeedId>("normal");
	const [loopScope, setLoopScope] = useState<LoopScopeId>("clip");
	const [kenBurnsStrength, setKenBurnsStrength] =
		useState<KenBurnsStrengthId>("normal");
	const [kenBurnsScope, setKenBurnsScope] = useState<KenBurnsScopeId>("clip");
	const [comboScope, setComboScope] = useState<ComboScopeId>("clip");
	const [motionScope, setMotionScope] = useState<MotionScopeId>("clip");
	const [motionSeconds, setMotionSeconds] = useState<number>(
		DEFAULT_MOTION_SECONDS,
	);

	const apply = ({
		presetId,
		phase,
	}: {
		presetId: MotionPresetId;
		phase: MotionPhase;
	}) => {
		const label =
			MOTION_PRESETS.find((preset) => preset.id === presetId)?.label ??
			presetId;
		try {
			const canvas = editor.project.getActive().settings.canvasSize;
			if (motionScope === "track") {
				const track = findTrackInSceneTracks({
					tracks: editor.scenes.getActiveScene().tracks,
					trackId,
				});
				const targets = (track?.elements ?? [])
					.filter(isVisualElement)
					.sort((a, b) => a.startTime - b.startTime);
				const commands: ApplyMotionCommand[] = [];
				for (const target of targets) {
					const plans = planMotion({
						presetId,
						phase,
						elementDuration: target.duration,
						motionTicks: motionTicksForLength({ seconds: motionSeconds }),
						resting: restingValuesOf({ params: target.params }),
						canvas,
					});
					commands.push(
						new ApplyMotionCommand({
							trackId,
							elementId: target.id,
							plans,
							phase,
						}),
					);
				}

				if (commands.length === 0) {
					toast.info("No clips on this track.");
					return;
				}

				editor.command.execute({ command: new BatchCommand(commands) });
				toast.success(
					`${label} ${phase === "in" ? "in" : "out"} added to ${commands.length} clip${commands.length === 1 ? "" : "s"}`,
				);
				return;
			}

			const plans = planMotion({
				presetId,
				phase,
				elementDuration: element.duration,
				motionTicks: motionTicksForLength({ seconds: motionSeconds }),
				resting: restingValuesOf({ params: element.params }),
				canvas,
			});
			editor.command.execute({
				command: new ApplyMotionCommand({
					trackId,
					elementId: element.id,
					plans,
					phase,
				}),
			});
			toast.success(`${label} ${phase === "in" ? "in" : "out"} added`);
		} catch (error) {
			console.error(error);
			toast.error("Could not add this animation.");
		}
	};

	const applyLoop = ({ presetId }: { presetId: LoopPresetId }) => {
		const label =
			LOOP_PRESETS.find((preset) => preset.id === presetId)?.label ?? presetId;
		try {
			if (loopScope === "track") {
				const track = findTrackInSceneTracks({
					tracks: editor.scenes.getActiveScene().tracks,
					trackId,
				});
				const targets = (track?.elements ?? [])
					.filter(isVisualElement)
					.sort((a, b) => a.startTime - b.startTime);
				const commands: ApplyMotionCommand[] = [];
				for (const target of targets) {
					const plans = planLoop({
						presetId,
						elementDuration: target.duration,
						resting: restingValuesOf({ params: target.params }),
						periodTicks: loopPeriodTicks({ presetId, speed: loopSpeed }),
					});
					commands.push(
						new ApplyMotionCommand({
							trackId,
							elementId: target.id,
							plans,
							phase: "in",
						}),
					);
				}

				if (commands.length === 0) {
					toast.info("No clips on this track.");
					return;
				}

				editor.command.execute({ command: new BatchCommand(commands) });
				toast.success(
					`${label} loop added to ${commands.length} clip${commands.length === 1 ? "" : "s"}`,
				);
				return;
			}

			const plans = planLoop({
				presetId,
				elementDuration: element.duration,
				resting: restingValuesOf({ params: element.params }),
				periodTicks: loopPeriodTicks({ presetId, speed: loopSpeed }),
			});
			editor.command.execute({
				command: new ApplyMotionCommand({
					trackId,
					elementId: element.id,
					plans,
					phase: "in",
				}),
			});
			toast.success(`${label} loop added`);
		} catch (error) {
			console.error(error);
			toast.error("Could not add this animation.");
		}
	};

	const applyKenBurns = ({ presetId }: { presetId: KenBurnsPresetId }) => {
		const label =
			KEN_BURNS_PRESETS.find((preset) => preset.id === presetId)?.label ??
			presetId;
		try {
			if (kenBurnsScope === "track") {
				const track = findTrackInSceneTracks({
					tracks: editor.scenes.getActiveScene().tracks,
					trackId,
				});
				const ids = kenBurnsImageIds({ elements: track?.elements ?? [] });
				const commands: ApplyMotionCommand[] = [];
				for (const elementId of ids) {
					const target = track?.elements.find(
						(candidate) => candidate.id === elementId,
					);
					if (target?.type !== "image") continue;

					const plans = planKenBurns({
						presetId,
						strength: kenBurnsStrength,
						elementDuration: target.duration,
						resting: restingValuesOf({ params: target.params }),
					});
					commands.push(
						new ApplyMotionCommand({
							trackId,
							elementId: target.id,
							plans,
							phase: "in",
						}),
					);
				}

				if (commands.length === 0) {
					toast.info("No images on this track.");
					return;
				}

				editor.command.execute({ command: new BatchCommand(commands) });
				toast.success(
					`${label} added to ${commands.length} image${commands.length === 1 ? "" : "s"}`,
				);
				return;
			}

			const plans = planKenBurns({
				presetId,
				strength: kenBurnsStrength,
				elementDuration: element.duration,
				resting: restingValuesOf({ params: element.params }),
			});
			editor.command.execute({
				command: new ApplyMotionCommand({
					trackId,
					elementId: element.id,
					plans,
					phase: "in",
				}),
			});
			toast.success(`${label} added`);
		} catch (error) {
			console.error(error);
			toast.error("Could not add this animation.");
		}
	};

	const applyCombo = ({ presetId }: { presetId: ComboPresetId }) => {
		const label =
			COMBO_PRESETS.find((preset) => preset.id === presetId)?.label ?? presetId;
		try {
			const canvasSize = editor.project.getActive().settings.canvasSize;

			// A combo replaces whatever motion the clip already had, as one step.
			const commandsFor = ({
				elementId,
				duration,
				params,
			}: {
				elementId: string;
				duration: number;
				params: Record<string, unknown> | undefined;
			}): (ApplyMotionCommand | ClearMotionCommand)[] | null => {
				const plans = planCombo({
					preset: presetId,
					durationTicks: duration,
					resting: restingValuesOf({ params }),
					canvasSize,
				});
				if (plans.length === 0) return null;

				return [
					new ClearMotionCommand({ trackId, elementId }),
					new ApplyMotionCommand({ trackId, elementId, plans, phase: "in" }),
				];
			};

			if (comboScope === "track") {
				const track = findTrackInSceneTracks({
					tracks: editor.scenes.getActiveScene().tracks,
					trackId,
				});
				const targets = (track?.elements ?? [])
					.filter(isVisualElement)
					.sort((a, b) => a.startTime - b.startTime);
				const commands: (ApplyMotionCommand | ClearMotionCommand)[] = [];
				let applied = 0;
				for (const target of targets) {
					const targetCommands = commandsFor({
						elementId: target.id,
						duration: target.duration,
						params: target.params,
					});
					if (!targetCommands) continue;

					commands.push(...targetCommands);
					applied++;
				}

				if (applied === 0) {
					toast.info(
						targets.length === 0
							? "No clips on this track."
							: "Clip too short for a combo",
					);
					return;
				}

				editor.command.execute({ command: new BatchCommand(commands) });
				toast.success(
					`${label} combo added to ${applied} clip${applied === 1 ? "" : "s"}`,
				);
				return;
			}

			const commands = commandsFor({
				elementId: element.id,
				duration: element.duration,
				params: element.params,
			});
			if (!commands) {
				toast.info("Clip too short for a combo");
				return;
			}

			editor.command.execute({ command: new BatchCommand(commands) });
			toast.success(`${label} combo added`);
		} catch (error) {
			console.error(error);
			toast.error("Could not add this animation.");
		}
	};

	const clearMotion = () => {
		try {
			editor.command.execute({
				command: new ClearMotionCommand({
					trackId,
					elementId: element.id,
				}),
			});
			toast.success("Motion removed");
		} catch (error) {
			console.error(error);
			toast.error("Could not remove the motion.");
		}
	};

	const clearMotionOnTrack = () => {
		try {
			const track = findTrackInSceneTracks({
				tracks: editor.scenes.getActiveScene().tracks,
				trackId,
			});
			const ids = motionElementIds({ elements: track?.elements ?? [] });
			if (ids.length === 0) {
				toast.info("No clips with motion on this track.");
				return;
			}

			editor.command.execute({
				command: new BatchCommand(
					ids.map(
						(elementId) => new ClearMotionCommand({ trackId, elementId }),
					),
				),
			});
			toast.success(
				`Motion removed from ${ids.length} clip${ids.length === 1 ? "" : "s"}`,
			);
		} catch (error) {
			console.error(error);
			toast.error("Could not remove the motion.");
		}
	};

	return (
		<>
			<Section collapsible sectionKey={`${element.id}:animation-in`}>
				<SectionHeader>
					<SectionTitle>In</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<SectionField label="Apply to">
							<div className="flex flex-wrap gap-1">
								{MOTION_SCOPES.map((scope) => (
									<Button
										key={scope.id}
										variant={motionScope === scope.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setMotionScope(scope.id)}
									>
										{scope.label}
									</Button>
								))}
							</div>
						</SectionField>
						<SectionField label="Length">
							<div className="flex flex-wrap gap-1">
								{MOTION_LENGTH_SECONDS.map((seconds) => (
									<Button
										key={seconds}
										variant={motionSeconds === seconds ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setMotionSeconds(seconds)}
									>
										{`${formatMotionSeconds({ seconds })} s`}
									</Button>
								))}
							</div>
						</SectionField>
						<div className="grid grid-cols-2 gap-2">
							{MOTION_PRESETS.map((preset) => (
								<Button
									key={preset.id}
									variant="outline"
									size="sm"
									className="justify-start"
									onClick={() => apply({ presetId: preset.id, phase: "in" })}
								>
									{preset.label}
								</Button>
							))}
						</div>
						<p className="text-muted-foreground text-xs">
							{motionLengthHint({ seconds: motionSeconds, phase: "in" })}
						</p>
					</SectionFields>
				</SectionContent>
			</Section>
			<Section collapsible sectionKey={`${element.id}:animation-out`}>
				<SectionHeader>
					<SectionTitle>Out</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<SectionField label="Apply to">
							<div className="flex flex-wrap gap-1">
								{MOTION_SCOPES.map((scope) => (
									<Button
										key={scope.id}
										variant={motionScope === scope.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setMotionScope(scope.id)}
									>
										{scope.label}
									</Button>
								))}
							</div>
						</SectionField>
						<SectionField label="Length">
							<div className="flex flex-wrap gap-1">
								{MOTION_LENGTH_SECONDS.map((seconds) => (
									<Button
										key={seconds}
										variant={motionSeconds === seconds ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setMotionSeconds(seconds)}
									>
										{`${formatMotionSeconds({ seconds })} s`}
									</Button>
								))}
							</div>
						</SectionField>
						<div className="grid grid-cols-2 gap-2">
							{MOTION_PRESETS.map((preset) => (
								<Button
									key={preset.id}
									variant="outline"
									size="sm"
									className="justify-start"
									onClick={() => apply({ presetId: preset.id, phase: "out" })}
								>
									{preset.label}
								</Button>
							))}
						</div>
						<p className="text-muted-foreground text-xs">
							{motionLengthHint({ seconds: motionSeconds, phase: "out" })}
						</p>
					</SectionFields>
				</SectionContent>
			</Section>
			<Section collapsible sectionKey={`${element.id}:animation-loop`}>
				<SectionHeader>
					<SectionTitle>Loop</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<SectionField label="Speed">
							<div className="flex flex-wrap gap-1">
								{LOOP_SPEEDS.map((speed) => (
									<Button
										key={speed.id}
										variant={loopSpeed === speed.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setLoopSpeed(speed.id)}
									>
										{speed.label}
									</Button>
								))}
							</div>
						</SectionField>
						<SectionField label="Apply to">
							<div className="flex flex-wrap gap-1">
								{LOOP_SCOPES.map((scope) => (
									<Button
										key={scope.id}
										variant={loopScope === scope.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setLoopScope(scope.id)}
									>
										{scope.label}
									</Button>
								))}
							</div>
						</SectionField>
						<div className="grid grid-cols-2 gap-2">
							{LOOP_PRESETS.map((preset) => (
								<Button
									key={preset.id}
									variant="outline"
									size="sm"
									className="justify-start"
									onClick={() => applyLoop({ presetId: preset.id })}
								>
									{preset.label}
								</Button>
							))}
						</div>
						<p className="text-muted-foreground text-xs">
							Repeats for the whole clip. Replaces In and Out on the same
							properties.
						</p>
					</SectionFields>
				</SectionContent>
			</Section>
			<Section collapsible sectionKey={`${element.id}:animation-ken-burns`}>
				<SectionHeader>
					<SectionTitle>Ken Burns</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<SectionField label="Strength">
							<div className="flex flex-wrap gap-1">
								{KEN_BURNS_STRENGTHS.map((s) => (
									<Button
										key={s.id}
										variant={kenBurnsStrength === s.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setKenBurnsStrength(s.id)}
									>
										{s.label}
									</Button>
								))}
							</div>
						</SectionField>
						<SectionField label="Apply to">
							<div className="flex flex-wrap gap-1">
								{KEN_BURNS_SCOPES.map((scope) => (
									<Button
										key={scope.id}
										variant={kenBurnsScope === scope.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setKenBurnsScope(scope.id)}
									>
										{scope.label}
									</Button>
								))}
							</div>
						</SectionField>
						<div className="grid grid-cols-2 gap-2">
							{KEN_BURNS_PRESETS.map((preset) => (
								<Button
									key={preset.id}
									variant="outline"
									size="sm"
									className="justify-start"
									onClick={() => applyKenBurns({ presetId: preset.id })}
								>
									{preset.label}
								</Button>
							))}
						</div>
						<p className="text-muted-foreground text-xs">
							One slow move from the start of the clip to the end. Best on
							photos.
						</p>
					</SectionFields>
				</SectionContent>
			</Section>
			<Section collapsible sectionKey={`${element.id}:animation-combo`}>
				<SectionHeader>
					<SectionTitle>Combo</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<SectionField label="Apply to">
							<div className="flex flex-wrap gap-1">
								{COMBO_SCOPES.map((scope) => (
									<Button
										key={scope.id}
										variant={comboScope === scope.id ? "secondary" : "ghost"}
										size="sm"
										onClick={() => setComboScope(scope.id)}
									>
										{scope.label}
									</Button>
								))}
							</div>
						</SectionField>
						<div className="grid grid-cols-2 gap-2">
							{COMBO_PRESETS.map((preset) => (
								<Button
									key={preset.id}
									variant="outline"
									size="sm"
									className="justify-start"
									onClick={() => applyCombo({ presetId: preset.id })}
								>
									{preset.label}
								</Button>
							))}
						</div>
						<p className="text-muted-foreground text-xs">
							One move across the whole clip: it enters, settles and leaves
							again. Replaces other motion on the same clip.
						</p>
					</SectionFields>
				</SectionContent>
			</Section>
			<Section collapsible sectionKey={`${element.id}:animation-remove`}>
				<SectionHeader>
					<SectionTitle>Remove</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<Button
							variant="outline"
							size="sm"
							className="justify-start"
							disabled={!hasMotion({ animations: element.animations })}
							onClick={clearMotion}
						>
							Remove all motion
						</Button>
						<Button
							variant="outline"
							size="sm"
							className="justify-start"
							onClick={clearMotionOnTrack}
						>
							Remove motion from every clip on this track
						</Button>
						<p className="text-muted-foreground text-xs">
							Clears In, Out, Loop, Ken Burns and Combo moves. Volume and
							effects stay.
						</p>
					</SectionFields>
				</SectionContent>
			</Section>
		</>
	);
}
