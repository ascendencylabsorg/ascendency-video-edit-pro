const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

const MAX_BASE_LENGTH = 60;

const pad = ({ value }: { value: number }) => value.toString().padStart(2, "0");

/** A project name from an earlier save is stripped back to its base, so copies do not stack versions. */
const baseName = ({ name }: { name: string }) => {
	const stripped = name.replace(/\s*\(version\b[^)]*\)\s*$/, "").trim();
	return stripped.slice(0, MAX_BASE_LENGTH) || "Project";
};

/** The name a copy saved at `at` gets: "My film (version 5 Dec 18:42)". */
export function versionName({ name, at }: { name: string; at: Date }): string {
	const base = baseName({ name });
	const day = at.getDate();
	const month = MONTHS[at.getMonth()];
	const hours = pad({ value: at.getHours() });
	const minutes = pad({ value: at.getMinutes() });
	return `${base} (version ${day} ${month} ${hours}:${minutes})`;
}
