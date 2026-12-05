import { useRef, useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { reverseClip } from "@/reverse";
import { NumberField } from "@/components/ui/number-field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import { DashboardSpeed02Icon } from "@hugeicons/core-free-icons";
import { buildConstantRetime } from "@/retime";
import {
	clipSeconds,
	formatDurationSeconds,
	rateForDuration,
} from "@/speed/duration";
import {
	NO_CURVE,
	SPEED_CURVE_OPTIONS,
	curveChoiceOf,
	retimeForChoice,
} from "@/speed/curve-choice";
import {
	CURVE_MAX_POINTS,
	CURVE_MIN_POINTS,
	addCurvePoint,
	removeCurvePoint,
	setCurvePoint,
} from "@/speed/curve-points";
import {
	DEFAULT_RETIME_RATE,
	MIN_RETIME_RATE,
	MAX_RETIME_RATE,
	clampRetimeRate,
	canMaintainPitch,
} from "@/retime/rate";
import type { AudioElement, RetimeConfig, VideoElement } from "@/timeline";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { usePropertyDraft } from "@/components/editor/panels/properties/hooks/use-property-draft";
import {
	formatNumberForDisplay,
	getFractionDigitsForStep,
	snapToStep,
} from "@/utils/math";

const SPEED_STEP = 0.01;
const SPEED_FRACTION_DIGITS = getFractionDigitsForStep({ step: SPEED_STEP });

function rateToDisplay({ rate }: { rate: number }): string {
	return formatNumberForDisplay({
		value: rate,
		fractionDigits: SPEED_FRACTION_DIGITS,
	});
}

function parseSpeedInput({ input }: { input: string }): number | null {
	const parsed = parseFloat(input);
	if (Number.isNaN(parsed)) return null;
	return clampRetimeRate({
		rate: snapToStep({ value: parsed, step: SPEED_STEP }),
	});
}

function buildRetime({
	rate,
	maintainPitch,
}: {
	rate: number;
	maintainPitch: boolean;
}) {
	if (rate === DEFAULT_RETIME_RATE && !maintainPitch) return undefined;
	return buildConstantRetime({ rate, maintainPitch });
}

function CurvePointField({
	retime,
	index,
	trackId,
	elementId,
}: {
	retime: RetimeConfig;
	index: number;
	trackId: string;
	elementId: string;
}) {
	const editor = useEditor();
	const value = retime.curve?.points[index] ?? 1;
	const pendingValueRef = useRef(value);

	const pointDraft = usePropertyDraft({
		displayValue: formatNumberForDisplay({ value, fractionDigits: 2 }),
		parse: (input) => {
			const parsed = parseFloat(input);
			return Number.isNaN(parsed) ? null : parsed;
		},
		onPreview: (nextValue) => {
			pendingValueRef.current = nextValue;
		},
		onStartEditing: () => {
			pendingValueRef.current = value;
		},
		onCommit: () => {
			editor.timeline.updateElementRetime({
				trackId,
				elementId,
				retime: setCurvePoint({
					retime,
					index,
					value: pendingValueRef.current,
				}),
			});
		},
	});

	return (
		<NumberField
			aria-label={`Curve point ${index + 1}`}
			value={pointDraft.displayValue}
			suffix="x"
			onFocus={pointDraft.onFocus}
			onChange={pointDraft.onChange}
			onBlur={pointDraft.onBlur}
		/>
	);
}

export function SpeedTab({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const rate = clampRetimeRate({
		rate: element.retime?.rate ?? DEFAULT_RETIME_RATE,
	});
	const isPitchPreserveAvailable = canMaintainPitch({ rate });
	const maintainPitch = element.retime?.maintainPitch ?? false;
	const curveChoice = curveChoiceOf({ retime: element.retime });
	const curveRetime = curveChoice === NO_CURVE ? undefined : element.retime;
	const curve = curveRetime?.curve;
	const pendingRateRef = useRef(rate);
	const [reversing, setReversing] = useState(false);
	const [reverseProgress, setReverseProgress] = useState(0);
	const reverseAbortRef = useRef<AbortController | null>(null);

	const commitRetime = ({
		rate: nextRate,
		maintainPitch: nextMaintainPitch,
	}: {
		rate: number;
		maintainPitch: boolean;
	}) => {
		editor.timeline.updateElementRetime({
			trackId,
			elementId: element.id,
			retime: buildRetime({ rate: nextRate, maintainPitch: nextMaintainPitch }),
		});
	};

	const speedDraft = usePropertyDraft({
		displayValue: rateToDisplay({ rate }),
		parse: (input) => parseSpeedInput({ input }),
		onPreview: (nextRate) => {
			pendingRateRef.current = nextRate;
			editor.timeline.previewElements({
				updates: [
					{
						trackId,
						elementId: element.id,
						updates: {
							retime: buildRetime({ rate: nextRate, maintainPitch }),
						},
					},
				],
			});
		},
		onCommit: () => {
			commitRetime({ rate: pendingRateRef.current, maintainPitch });
		},
	});

	const sourceSpan = element.duration * rate;
	const durationDraft = usePropertyDraft({
		displayValue: formatDurationSeconds({
			seconds: clipSeconds({ duration: element.duration }),
		}),
		parse: (input) =>
			rateForDuration({ sourceSpan, targetSeconds: parseFloat(input) }),
		onPreview: (nextRate) => {
			pendingRateRef.current = nextRate;
			editor.timeline.previewElements({
				updates: [
					{
						trackId,
						elementId: element.id,
						updates: {
							retime: buildRetime({ rate: nextRate, maintainPitch }),
						},
					},
				],
			});
		},
		onCommit: () => {
			commitRetime({ rate: pendingRateRef.current, maintainPitch });
		},
	});

	const runReverse = async () => {
		if (element.type !== "video") return;

		const controller = new AbortController();
		reverseAbortRef.current = controller;
		setReversing(true);
		setReverseProgress(0);

		try {
			const result = await reverseClip({
				editor,
				trackId,
				element,
				onProgress: setReverseProgress,
				signal: controller.signal,
			});
			if (!result.ok) {
				toast.error(result.message);
				return;
			}
			toast.success("Clip reversed");
		} catch (error) {
			if (controller.signal.aborted) {
				toast.info("Reverse cancelled");
				return;
			}
			toast.error(
				error instanceof Error && error.message
					? error.message
					: "Could not reverse this clip",
			);
		} finally {
			reverseAbortRef.current = null;
			setReversing(false);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:speed`}>
			<SectionHeader>
				<SectionTitle>Speed</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<SectionField label="Speed">
						<NumberField
							icon={<HugeiconsIcon icon={DashboardSpeed02Icon} />}
							value={speedDraft.displayValue}
							disabled={curveChoice !== NO_CURVE}
							suffix="x"
							scrubRanges={[
								{ from: 0.01, to: 1, pixelsPerUnit: 160 },
								{ from: 1, to: 5, pixelsPerUnit: 48 },
								{ from: 5, to: 100, pixelsPerUnit: 4 },
							]}
							scrubClamp={{ min: MIN_RETIME_RATE, max: MAX_RETIME_RATE }}
							onFocus={() => {
								pendingRateRef.current = rate;
								speedDraft.onFocus();
							}}
							onChange={speedDraft.onChange}
							onBlur={speedDraft.onBlur}
							onScrub={speedDraft.scrubTo}
							onScrubEnd={speedDraft.commitScrub}
							onReset={() =>
								commitRetime({ rate: DEFAULT_RETIME_RATE, maintainPitch })
							}
							isDefault={rate === DEFAULT_RETIME_RATE}
						/>
					</SectionField>
					{curveChoice === NO_CURVE && (
						<SectionField label="Duration">
							<NumberField
								value={durationDraft.displayValue}
								suffix="s"
								onFocus={() => {
									pendingRateRef.current = rate;
									durationDraft.onFocus();
								}}
								onChange={durationDraft.onChange}
								onBlur={durationDraft.onBlur}
								onReset={() =>
									commitRetime({ rate: DEFAULT_RETIME_RATE, maintainPitch })
								}
								isDefault={rate === DEFAULT_RETIME_RATE}
							/>
						</SectionField>
					)}
					<SectionField label="Speed curve">
						<Select
							value={curveChoice}
							onValueChange={(choice) =>
								editor.timeline.updateElementRetime({
									trackId,
									elementId: element.id,
									retime: retimeForChoice({ choice, element }),
								})
							}
						>
							<SelectTrigger className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{SPEED_CURVE_OPTIONS.map((option) => (
									<SelectItem key={option.value} value={option.value}>
										{option.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
					{curve && curveRetime && (
						<SectionField label="Curve points">
							<div className="flex flex-col gap-2">
								<div className="grid grid-cols-5 gap-1.5">
									{curve.points.map((_, index) => (
										<CurvePointField
											key={`${element.id}-point-${index}`}
											retime={curveRetime}
											index={index}
											trackId={trackId}
											elementId={element.id}
										/>
									))}
								</div>
								<div className="flex gap-2">
									<Button
										variant="outline"
										size="sm"
										disabled={curve.points.length >= CURVE_MAX_POINTS}
										onClick={() =>
											editor.timeline.updateElementRetime({
												trackId,
												elementId: element.id,
												retime: addCurvePoint({ retime: curveRetime }),
											})
										}
									>
										Add point
									</Button>
									<Button
										variant="outline"
										size="sm"
										disabled={curve.points.length <= CURVE_MIN_POINTS}
										onClick={() =>
											editor.timeline.updateElementRetime({
												trackId,
												elementId: element.id,
												retime: removeCurvePoint({
													retime: curveRetime,
													index: curve.points.length - 1,
												}),
											})
										}
									>
										Remove point
									</Button>
								</div>
							</div>
						</SectionField>
					)}
					<div className="flex items-center justify-between">
						<span className="text-sm">Change pitch</span>
						<Switch
							checked={!maintainPitch}
							disabled={!isPitchPreserveAvailable}
							onCheckedChange={(checked) =>
								commitRetime({ rate, maintainPitch: !checked })
							}
						/>
					</div>
					{element.type === "video" && (
						<div className="flex items-center gap-2">
							<Button
								variant="secondary"
								size="sm"
								disabled={reversing}
								onClick={() => void runReverse()}
							>
								{reversing
									? `Reversing… ${Math.round(reverseProgress * 100)}%`
									: "Reverse"}
							</Button>
							{reversing && (
								<Button
									variant="ghost"
									size="sm"
									onClick={() => reverseAbortRef.current?.abort()}
								>
									Cancel
								</Button>
							)}
						</div>
					)}
					{element.type === "video" && (
						<>
							<div className="flex items-center justify-between">
								<span className="text-sm">Smooth slow motion</span>
								<Switch
									checked={element.params.frameBlend === true}
									onCheckedChange={(checked) =>
										editor.timeline.updateElements({
											updates: [
												{
													trackId,
													elementId: element.id,
													patch: {
														params: {
															...element.params,
															frameBlend: checked,
														},
													},
												},
											],
										})
									}
								/>
							</div>
							{rate >= DEFAULT_RETIME_RATE && (
								<p className="text-muted-foreground text-xs">
									Works when the clip is slowed down
								</p>
							)}
						</>
					)}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
