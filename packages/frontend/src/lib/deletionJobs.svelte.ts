import { api } from '$lib/api.client';
import { invalidateAll } from '$app/navigation';
import type { DeletionJob } from '@open-archiver/types';

const POLL_MS = 2000;

export const deletionJobs = $state<{ list: DeletionJob[] }>({ list: [] });

export const isActive = (job: DeletionJob) => job.status === 'queued' || job.status === 'running';

let timer: ReturnType<typeof setTimeout> | undefined;

async function read(path: string, options?: RequestInit) {
	const res = await api(path, options);
	const body = res.status === 204 ? null : await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(body?.message ?? res.statusText);
	return body;
}

/** Reads the jobs, and keeps reading while any is unfinished. */
export async function refreshDeletionJobs() {
	clearTimeout(timer);
	const running = deletionJobs.list.filter(isActive).map((job) => job.id);
	try {
		deletionJobs.list = await read('/deletion-jobs');
	} catch {
		// Tried again below, if something was running.
	}
	// What a finished job deleted should leave the page that is open.
	if (deletionJobs.list.some((job) => running.includes(job.id) && !isActive(job))) {
		await invalidateAll();
	}
	if (deletionJobs.list.some(isActive)) timer = setTimeout(refreshDeletionJobs, POLL_MS);
}

export function stopWatchingDeletionJobs() {
	clearTimeout(timer);
}

export async function startDeletionJob(ids: string[], label: string) {
	const job: DeletionJob = await read('/deletion-jobs', {
		method: 'POST',
		body: JSON.stringify({ ids, label }),
	});
	showDeletionJob(job);
}

/** Shows a job just started, without waiting for the next read. */
export function showDeletionJob(job: DeletionJob) {
	deletionJobs.list = [job, ...deletionJobs.list.filter((other) => other.id !== job.id)];
	void refreshDeletionJobs();
}

/** Stops a running job, or hides a finished one. */
export async function stopOrDismissDeletionJob(id: string) {
	await read(`/deletion-jobs/${id}`, { method: 'DELETE' });
	await refreshDeletionJobs();
}
