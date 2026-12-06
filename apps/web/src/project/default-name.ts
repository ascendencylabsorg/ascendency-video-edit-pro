/** The creation time in the name, as CapCut and DaVinci Resolve default it, so a list of projects can be told apart. */
export function defaultProjectName({ at }: { at: Date }): string {
	const date = [
		at.getFullYear(),
		pad({ value: at.getMonth() + 1 }),
		pad({ value: at.getDate() }),
	].join("-");
	// A dot, not a colon, between hours and minutes: the name is also used for file names.
	const time = `${pad({ value: at.getHours() })}.${pad({ value: at.getMinutes() })}`;
	return `Project ${date} ${time}`;
}

function pad({ value }: { value: number }): string {
	return String(value).padStart(2, "0");
}
