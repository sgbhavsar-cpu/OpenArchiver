import { api } from '$lib/server/api';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ArchiveAnalytics, AttachmentAnalytics, SafeIngestionSource } from '@open-archiver/types';

export const load: PageServerLoad = async (event) => {
	const { searchParams } = event.url;
	const sourcesRes = await api('/ingestion-sources', event);
	const sources: SafeIngestionSource[] = sourcesRes.ok ? await sourcesRes.json() : [];
	const sourceId = searchParams.get('source') || sources[0]?.id || '';
	const domain = searchParams.get('domain');
	const recipientDomain = searchParams.get('recipientDomain');
	const from = searchParams.get('from') ?? '';
	const to = searchParams.get('to') ?? '';

	let analytics: ArchiveAnalytics | null = null;
	let attachmentStats: AttachmentAnalytics | null = null;
	if (sourceId) {
		const query = new URLSearchParams({ from, to });
		if (domain !== null) query.set('domain', domain);
		if (recipientDomain !== null) query.set('recipientDomain', recipientDomain);
		const res = await api(
			`/archived-emails/ingestion-source/${sourceId}/analytics?${query}`,
			event
		);
		const json = await res.json();
		if (!res.ok) throw error(res.status, json.message || 'Failed to load the analysis.');
		analytics = json;
		query.set('source', sourceId);
		const stats = await api(`/attachments/analytics?${query}`, event);
		if (stats.ok) attachmentStats = await stats.json();
	}

	return {
		sources: sources.map(({ id, name }) => ({ id, name })),
		sourceId,
		domain,
		recipientDomain,
		from,
		to,
		analytics,
		attachmentStats,
	};
};
