"use client";

import { useMemo, useState } from "react";
import { useSecondsNow } from "@/utils/use-client-clock";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Button } from "../ui/button";
import { cn } from "@/utils/ui";

/**
 * The V1 header clock, ported from cb-system v1-kit/v1-clock.js: the time on a solid contrasting plate in the device's
 * own time zone (never a hard-coded city), 12/24-hour on click, and extra clocks (a city or a label such as a client's
 * name) with their offset and day or night, remembered on this device under the kit's own key.
 */

const STORAGE_KEY = "v1-clocks";
type ExtraClock = { tz: string; label?: string };

const city = (tz: string) => (tz.split("/").pop() ?? tz).replace(/_/g, " ");

export function clockParts({ tz, date, hour12 }: { tz: string; date: Date; hour12: boolean }) {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: tz,
		hour: "2-digit",
		minute: "2-digit",
		hour12,
		weekday: "short",
		day: "numeric",
		month: "short",
		timeZoneName: "shortOffset",
	}).formatToParts(date);
	return Object.fromEntries(parts.map((part) => [part.type, part.value])) as Record<string, string>;
}

export function offsetLabel({ tz, base, date }: { tz: string; base: string; date: Date }): string {
	const there = new Date(date.toLocaleString("en-US", { timeZone: tz }));
	const here = new Date(date.toLocaleString("en-US", { timeZone: base }));
	const hours = Math.round(((there.getTime() - here.getTime()) / 36e5) * 2) / 2;
	return hours === 0 ? "same time" : `${hours > 0 ? "+" : "−"}${Math.abs(hours)}h`;
}

function zones(): string[] {
	try {
		return Intl.supportedValuesOf("timeZone");
	} catch {
		return ["UTC", "Europe/London", "Europe/Paris", "Asia/Dubai", "Asia/Bangkok", "Asia/Shanghai", "America/New_York", "America/Los_Angeles", "Australia/Sydney"];
	}
}

function resolveZone(query: string): string | null {
	const wanted = query.trim();
	if (!wanted) return null;
	const all = zones();
	if (all.includes(wanted)) return wanted;
	const needle = wanted.toLowerCase().replace(/\s+/g, "_");
	return all.find((zone) => zone.toLowerCase().endsWith(`/${needle}`)) ?? all.find((zone) => zone.toLowerCase().includes(needle)) ?? null;
}

export function isValidTimeZone(tz: string): boolean {
	try {
		new Intl.DateTimeFormat("en-GB", { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

/** Saved extra clocks, keeping only entries with a real time zone: a damaged entry is dropped, never allowed to crash the header. */
export function parseExtras(raw: string | null): ExtraClock[] {
	try {
		const stored: unknown = JSON.parse(raw ?? "[]");
		if (!Array.isArray(stored)) return [];
		return stored.flatMap((item): ExtraClock[] => {
			if (typeof item !== "object" || item === null || !("tz" in item) || typeof item.tz !== "string" || !isValidTimeZone(item.tz)) return [];
			const label = "label" in item && typeof item.label === "string" ? item.label.slice(0, 24) : undefined;
			return [{ tz: item.tz, label }];
		});
	} catch {
		return [];
	}
}

function loadExtras(): ExtraClock[] {
	try {
		return parseExtras(localStorage.getItem(STORAGE_KEY));
	} catch {
		return [];
	}
}

export function HeaderClock({ className }: { className?: string }) {
	const seconds = useSecondsNow();
	const [hour12, setHour12] = useState(false);
	const [extras, setExtras] = useState<ExtraClock[]>(() => (typeof window === "undefined" ? [] : loadExtras()));
	const [query, setQuery] = useState("");
	const [label, setLabel] = useState("");
	const [error, setError] = useState<string | null>(null);
	const base = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

	const saveExtras = (next: ExtraClock[]) => {
		setExtras(next);
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		} catch {
			// Private browsing: kept for this session only.
		}
	};

	const addClock = () => {
		const tz = resolveZone(query);
		if (!tz) {
			setError(`No time zone matches "${query}". Try a city such as Dubai or New York.`);
			return;
		}
		saveExtras([...extras, { tz, label: label.trim() || undefined }]);
		setQuery("");
		setLabel("");
		setError(null);
	};

	if (seconds === 0) return <div className={cn("h-10 w-[11.5rem]", className)} aria-hidden />;
	const now = new Date(seconds * 1000);
	const main = clockParts({ tz: base, date: now, hour12 });

	return (
		<div className={cn("flex shrink-0 items-center gap-1.5", className)} data-tour="clock">
			<div
				role="timer"
				aria-live="off"
				aria-label={`Time: ${main.hour}:${main.minute}, ${main.weekday} ${main.day} ${main.month}, ${city(base)}`}
				className="flex shrink-0 items-center gap-2.5 py-1 pr-3 pl-2.5 whitespace-nowrap"
				style={{
					background: "var(--clock-bg)",
					color: "var(--clock-fg)",
					borderBottom: "2px solid var(--clock-edge)",
					clipPath: "polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 8px 100%, 0 calc(100% - 8px))",
				}}
			>
				<button
					type="button"
					onClick={() => setHour12((value) => !value)}
					title="Switch between 12 and 24 hour"
					className="font-mono text-[1.35rem] leading-none font-semibold tabular-nums"
					style={{ color: "var(--clock-fg)" }}
				>
					{main.hour}:{main.minute}
					{hour12 && <span className="ml-1 align-[0.4rem] text-[0.6rem] tracking-widest uppercase">{main.dayPeriod}</span>}
				</button>
				<span className="hidden flex-col gap-0.5 font-mono text-[0.6rem] tracking-[0.12em] uppercase sm:flex" style={{ color: "var(--clock-meta)" }}>
					<span style={{ color: "var(--clock-fg)" }}>{city(base)}</span>
					<span>
						{main.weekday} {main.day} {main.month} · {main.timeZoneName}
					</span>
				</span>
			</div>
			<Popover>
				<PopoverTrigger asChild>
					<Button variant="ghost" className="hidden h-8 px-2 font-mono text-[0.65rem] tracking-wider uppercase sm:inline-flex" aria-label="Other clocks">
						{extras.length > 0 ? `+${extras.length}` : "+ Clock"}
					</Button>
				</PopoverTrigger>
				<PopoverContent align="end" className="w-72 space-y-3">
					<p className="text-sm font-medium">Other clocks</p>
					{extras.length === 0 && <p className="text-muted-foreground text-xs">Add a city, or a person&apos;s name and their time zone.</p>}
					<ul className="space-y-1.5">
						{extras.map((clock) => {
							const there = clockParts({ tz: clock.tz, date: now, hour12 });
							const minutes = (Number(clockParts({ tz: clock.tz, date: now, hour12: false }).hour) % 24) * 60;
							const isDay = minutes >= 360 && minutes < 1140;
							return (
								<li key={`${clock.tz}-${clock.label ?? ""}`} className="border-border flex items-center gap-2 rounded-md border px-2 py-1.5 font-mono text-xs">
									<span aria-label={isDay ? "daytime" : "night-time"} className={cn("size-2 rounded-full", isDay ? "bg-caution" : "bg-primary")} />
									<span className="flex-1 truncate uppercase">{clock.label ?? city(clock.tz)}</span>
									<span className="tabular-nums">
										{there.hour}:{there.minute}
									</span>
									<span className="text-muted-foreground">{offsetLabel({ tz: clock.tz, base, date: now })}</span>
									<button
										type="button"
										aria-label={`Remove ${clock.label ?? city(clock.tz)}`}
										className="text-muted-foreground hover:text-foreground px-1"
										onClick={() => saveExtras(extras.filter((item) => item !== clock))}
									>
										×
									</button>
								</li>
							);
						})}
					</ul>
					<form
						className="space-y-2"
						onSubmit={(event) => {
							event.preventDefault();
							addClock();
						}}
					>
						<input
							aria-label="Time zone or city"
							placeholder="City, e.g. Dubai or New York"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							className="border-border bg-input w-full rounded-md border px-2 py-1.5 text-sm"
						/>
						<input
							aria-label="Label (optional)"
							placeholder="Label (optional), e.g. a client"
							maxLength={24}
							value={label}
							onChange={(event) => setLabel(event.target.value)}
							className="border-border bg-input w-full rounded-md border px-2 py-1.5 text-sm"
						/>
						{error && <p className="text-destructive text-xs">{error}</p>}
						<Button type="submit" size="sm" className="w-full">
							Add clock
						</Button>
					</form>
				</PopoverContent>
			</Popover>
		</div>
	);
}
