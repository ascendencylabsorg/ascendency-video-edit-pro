/**
 * The latest save of each media asset. Media can be saved by an import, by its redo, or by undoing its removal; only a
 * failure of the most recent save may change what the project holds, so an old failure can never remove media that a
 * later save restored.
 */
const latest = new Map<string, number>();
let counter = 0;

export function beginMediaSave(assetId: string): number {
	counter += 1;
	latest.set(assetId, counter);
	return counter;
}

export function isLatestMediaSave({ assetId, token }: { assetId: string; token: number }): boolean {
	return latest.get(assetId) === token;
}
