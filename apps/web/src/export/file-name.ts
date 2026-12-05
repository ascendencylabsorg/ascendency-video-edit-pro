import { safeFileBase } from "@/interchange/timeline-file";

/** The download name for a rendered video: the typed name, else the project name. */
export function exportFileBase({
	typed,
	projectName,
}: {
	typed: string;
	projectName: string;
}): string {
	return safeFileBase(typed.trim().length > 0 ? typed : projectName);
}
