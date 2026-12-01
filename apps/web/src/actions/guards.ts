import { ACTIONS } from "./definitions";
import type { TAction, TActionWithOptionalArgs } from "./types";

/** Actions that cannot run without arguments, so they can never be bound to a keyboard shortcut. */
const ACTIONS_REQUIRING_ARGS = [
	"remove-media-asset",
	"remove-media-assets",
] as const satisfies ReadonlyArray<Exclude<TAction, TActionWithOptionalArgs>>;

// Compile-time guard: adding an action with required arguments without listing it above fails type-checking.
type UnlistedRequiredArgAction = Exclude<
	Exclude<TAction, TActionWithOptionalArgs>,
	(typeof ACTIONS_REQUIRING_ARGS)[number]
>;
const allRequiredArgActionsListed: [UnlistedRequiredArgAction] extends [never]
	? true
	: false = true;
void allRequiredArgActionsListed;

const REQUIRING_ARGS: ReadonlySet<string> = new Set(ACTIONS_REQUIRING_ARGS);

export function isAction(value: string): value is TAction {
	return Object.hasOwn(ACTIONS, value);
}

/** True when `value` is a defined action that can be triggered without arguments (e.g. from a keybinding). */
export function isActionWithOptionalArgs(
	value: string,
): value is TActionWithOptionalArgs {
	return isAction(value) && !REQUIRING_ARGS.has(value);
}
