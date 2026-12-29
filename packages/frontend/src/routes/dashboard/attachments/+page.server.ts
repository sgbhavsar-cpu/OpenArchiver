import { api } from '$lib/server/api';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { AttachmentFileList, RemovedFileList, SafeIngestionSource } from '@open-archiver/types';

const PARAMS = [
	'source',
	'q',
	'type',
	'minSize',
	'maxSize',
	'sort',
	'from',
	'to',
	'hideSmallImages',
	'page',
] as const;

export const load: PageServerLoad = async (event) => {
	const query = new URLSearchParams();
	for (const key of PARAMS) {
		const value = event.url.searchParams.get(key);
		if (value) query.set(key, value);
	}
	const removed = event.url.searchParams.get('view') === 'removed';
	const [sourcesRes, res] = await Promise.all([
		api('/ingestion-sources', event),
		api(`/attachments${removed ? '/removed' : ''}?${query}`, event),
	]);
	const sources: SafeIngestionSource[] = sourcesRes.ok ? await sourcesRes.json() : [];
	const json = await res.json();
	if (!res.ok) throw error(res.status, json.message || 'Failed to load the attachments.');

	return {
		sources: sources.map(({ id, name }) => ({ id, name })),
		filters: Object.fromEntries(query) as Partial<Record<(typeof PARAMS)[number], string>>,
		list: removed ? null : (json as AttachmentFileList),
		removed: removed ? (json as RemovedFileList) : null,
	};
};
