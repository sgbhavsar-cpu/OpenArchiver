import { api } from '$lib/server/api';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { CleanupPreview, CleanupRule, SafeIngestionSource } from '@open-archiver/types';

export const load: PageServerLoad = async (event) => {
	const rulesRes = await api('/cleanup/rules', event);
	const rulesJson = await rulesRes.json();
	if (!rulesRes.ok) {
		throw error(rulesRes.status, rulesJson.message || JSON.stringify(rulesJson));
	}
	const sourcesRes = await api('/ingestion-sources', event);
	const sources: SafeIngestionSource[] = sourcesRes.ok ? await sourcesRes.json() : [];

	const sourceId = event.url.searchParams.get('source') ?? '';
	const previewRes = await api(`/cleanup/preview?sourceId=${encodeURIComponent(sourceId)}`, event);
	const previewJson = await previewRes.json();
	if (!previewRes.ok) {
		throw error(previewRes.status, previewJson.message || JSON.stringify(previewJson));
	}

	return {
		sourceId,
		preview: previewJson as CleanupPreview,
		rules: rulesJson.rules as CleanupRule[],
		deletionEnabled: rulesJson.deletionEnabled as boolean,
		sources: sources.map(({ id, name }) => ({ id, name })),
	};
};
