import { api } from '$lib/api.client';

export interface DeleteResult {
	done: Set<string>;
	failed: number;
	/** The last error, when anything failed. */
	message: string;
}

/** Deletes one at a time, so that progress shows and the run can be stopped. */
export async function deleteEmails(
	ids: string[],
	onProgress: (deleted: number) => void,
	shouldStop: () => boolean
): Promise<DeleteResult> {
	const done = new Set<string>();
	let failed = 0;
	let failedInARow = 0;
	let message = '';
	for (const id of ids) {
		if (shouldStop()) break;
		try {
			const res = await api(`/archived-emails/${id}`, { method: 'DELETE' });
			if (res.ok) {
				done.add(id);
				onProgress(done.size);
				failedInARow = 0;
				continue;
			}
			const body = await res.json().catch(() => ({}));
			message = body.message || res.statusText;
		} catch (e) {
			message = e instanceof Error ? e.message : String(e);
		}
		failed++;
		// One held email is skipped; a run of failures means nothing will work.
		if (++failedInARow === 5) break;
	}
	return { done, failed, message };
}
