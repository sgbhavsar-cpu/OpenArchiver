import type { PageServerLoad, RequestEvent } from './$types';
import { api } from '$lib/server/api';
import type { FolderCount } from '$lib/folders';
import { parseSearchQuery } from '$lib/searchQuery';
import type { SearchResult, SafeIngestionSource, SemanticStatus } from '@open-archiver/types';

import type { MatchingStrategy } from '@open-archiver/types';

/** Query params that make up the advanced-search filter state, passed through verbatim. */
const FILTER_PARAMS = [
	'sources',
	'excludeSources',
	'from',
	'notFrom',
	'to',
	'notTo',
	'mailboxes',
	'dateFrom',
	'dateTo',
	'searchIn',
	'hasAttachments',
	'cc',
	'bcc',
	'sort',
	'folder',
	'subject',
	'exact',
	'ignore',
] as const;

/** The filters typed as text, which match part of a name unless marked exact. */
const TEXT_FIELDS = ['from', 'notFrom', 'to', 'notTo', 'cc', 'bcc', 'subject'] as const;

export type SearchFilterParams = Partial<Record<(typeof FILTER_PARAMS)[number], string>>;

async function performSearch(
	keywords: string,
	page: number,
	matchingStrategy: MatchingStrategy,
	filterParams: SearchFilterParams,
	event: RequestEvent
) {
	// Prefixes typed in the search box add to what the filter panel holds.
	const typed = parseSearchQuery(keywords);
	const params: Record<string, string> = { ...filterParams };
	for (const [key, value] of Object.entries(typed.filters)) {
		const joined = params[key] && (TEXT_FIELDS as readonly string[]).includes(key);
		params[key] = joined ? `${params[key]}${key === 'subject' ? ' ' : ','}${value}` : value;
	}
	const exact = new Set([...(params.exact?.split(',') ?? []), ...typed.exact]);
	delete params.exact;
	const present = TEXT_FIELDS.filter((field) => params[field]);
	const word = present.filter((field) => exact.has(field));
	const partial = present.filter((field) => !exact.has(field));
	if (word.length) params.word = word.join(',');
	if (partial.length) params.partial = partial.join(',');

	const highlightWith = (text: string | undefined) =>
		[text, params.subject, params.from, params.to].filter(Boolean).join(' ').replace(/,/g, ' ');
	// A removed tag changes how the words are read; it is not something to search for.
	const hasFilters = Object.keys(params).some((key) => key !== 'ignore');
	const base = {
		keywords,
		page,
		matchingStrategy,
		filterParams,
		highlightText: highlightWith(typed.text),
	};

	if (!typed.text && !hasFilters) {
		return { searchResult: null, ...base, page: 1 };
	}

	try {
		const query = new URLSearchParams();
		if (typed.text) {
			query.set('keywords', typed.text);
			query.set('smart', 'true');
		}
		query.set('page', String(page));
		query.set('limit', '20');
		query.set('matchingStrategy', matchingStrategy);
		for (const [key, value] of Object.entries(params)) {
			if (value) query.set(key, value);
		}
		// Keyword searches rank by relevance unless a date order was picked.
		if (!query.has('sort') && typed.text) query.set('sort', 'relevance');

		const response = await api(`/search?${query.toString()}`, event, { method: 'GET' });

		if (!response.ok) {
			const error = await response.json();
			return { searchResult: null, ...base, error: error.message };
		}

		const searchResult = (await response.json()) as SearchResult;
		// Mark what was really searched for, without filler words and what became tags.
		return {
			searchResult,
			...base,
			highlightText: highlightWith(searchResult.terms ?? typed.text),
		};
	} catch (error) {
		return {
			searchResult: null,
			...base,
			error: error instanceof Error ? error.message : 'Unknown error',
		};
	}
}

/** Loads the ingestion sources for the filter dropdown; null when the user may not list them. */
async function loadIngestionSources(
	event: RequestEvent
): Promise<{ id: string; name: string }[] | null> {
	try {
		const response = await api('/ingestion-sources', event, { method: 'GET' });
		if (!response.ok) return null;
		const sources = (await response.json()) as SafeIngestionSource[];
		return sources.map((s) => ({ id: s.id, name: s.name }));
	} catch {
		return null;
	}
}

/** Whether search by meaning is set up, and how far its processing has come. */
async function loadSemanticStatus(event: RequestEvent): Promise<SemanticStatus | null> {
	const response = await api('/search/semantic', event).catch(() => null);
	return response?.ok ? await response.json() : null;
}

/** The folder tree of each source, for the left-hand pane. */
async function loadFolders(event: RequestEvent, sources: { id: string; name: string }[]) {
	return Promise.all(
		sources.slice(0, 20).map(async (source) => {
			const response = await api(
				`/archived-emails/ingestion-source/${source.id}/folders`,
				event
			).catch(() => null);
			const folders: FolderCount[] = response?.ok ? await response.json() : [];
			return { ...source, folders };
		})
	);
}

export const load: PageServerLoad = async (event) => {
	const keywords = event.url.searchParams.get('keywords') || '';
	const page = parseInt(event.url.searchParams.get('page') || '1');
	const matchingStrategy = (event.url.searchParams.get('matchingStrategy') ||
		'last') as MatchingStrategy;

	const filterParams: SearchFilterParams = {};
	for (const param of FILTER_PARAMS) {
		const value = event.url.searchParams.get(param);
		if (value) filterParams[param] = value;
	}

	const [result, ingestionSources, semanticStatus] = await Promise.all([
		performSearch(keywords, page, matchingStrategy, filterParams, event),
		loadIngestionSources(event),
		loadSemanticStatus(event),
	]);

	const sourceFolders = await loadFolders(event, ingestionSources ?? []);

	return { ...result, ingestionSources, sourceFolders, semanticStatus };
};
