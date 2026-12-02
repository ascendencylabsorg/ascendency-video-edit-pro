/**
 * Why the editor could not reach the companion, in words the person can act on.
 *
 * Chrome's Local Network Access protection stops a public site from opening ws://127.0.0.1 unless the person allows
 * it. Chrome asks once; if the answer was "Block", every later attempt fails with the same browser error as a
 * companion that isn't running (measured 2 Dec 2026: ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS). So the editor
 * checks the permission and names the real cause.
 */

export type LocalNetworkPermission = "granted" | "denied" | "prompt" | "unknown";

export const BLOCKED_BY_BROWSER_MESSAGE =
	"Your browser is blocking this site from reaching the companion on this computer. Click the icon to the left of the address bar, open Site settings, set Local network access to Allow, then press Connect again.";

export const NOT_REACHED_MESSAGE =
	"Could not reach the companion. Check that your agent session from step 3 is still open and the code is less than 10 minutes old, then press Connect again. If your browser asks to let this site reach apps on this device, choose Allow.";

export function connectionFailureMessage({ permission }: { permission: LocalNetworkPermission }): string {
	return permission === "denied" ? BLOCKED_BY_BROWSER_MESSAGE : NOT_REACHED_MESSAGE;
}

/** The browser's Local Network Access permission for this site, or "unknown" where the browser doesn't report it. */
export async function localNetworkPermission(): Promise<LocalNetworkPermission> {
	try {
		// "local-network-access" is newer than the DOM type definitions, so the query goes through Reflect.
		const status: unknown = await Reflect.apply(navigator.permissions.query, navigator.permissions, [
			{ name: "local-network-access" },
		]);
		const state: unknown = status && typeof status === "object" ? Reflect.get(status, "state") : undefined;
		return state === "granted" || state === "denied" || state === "prompt" ? state : "unknown";
	} catch {
		return "unknown";
	}
}
