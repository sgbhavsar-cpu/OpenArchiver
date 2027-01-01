/** A background deletion, as shown to the person who started it. */
export interface DeletionJob {
	id: string;
	label: string;
	status: 'queued' | 'running' | 'done' | 'cancelled' | 'failed';
	total: number;
	deleted: number;
	failed: number;
	/** The last error, when anything failed. */
	error: string | null;
	createdAt: string;
}
