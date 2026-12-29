import { api } from '$lib/server/api';
import { error } from '@sveltejs/kit';
import type { FolderCount } from '$lib/folders';
import type { PageServerLoad } from './$types';
import type {
	EmailArrangement,
	EmailListFilters,
	IngestionSource,
	PaginatedArchivedEmails,
} from '@open-archiver/types';

export const load: PageServerLoad = async (event) => {
	const { url } = event;
	const ingestionSourceId = url.searchParams.get('ingestionSourceId');
	const page = url.searchParams.get('page') || '1';
	const limit = url.searchParams.get('limit') || '50';
	const folderParam = url.searchParams.get('folder');

	const sourcesResponse = await api('/ingestion-sources', event);
	const sourcesResponseText = await sourcesResponse.json();
	let ingestionSources: IngestionSource[] = sourcesResponseText;
	if (!sourcesResponse.ok) {
		if (sourcesResponse.status === 403) {
			ingestionSources = [];
		} else {
			return error(
				sourcesResponse.status,
				sourcesResponseText.message || 'Failed to load ingestion source.'
			);
		}
	}

	let archivedEmails: PaginatedArchivedEmails = {
		items: [],
		total: 0,
		page: 1,
		limit: 10,
	};

	// Use the provided ingestionSourceId, or default to the first one if it's not provided.
	const selectedIngestionSourceId = ingestionSourceId || ingestionSources[0]?.id;

	const arrange = (url.searchParams.get('arrange') ?? 'date_desc') as EmailArrangement;
	// Present-but-empty is meaningful for sender and domain (mail with no sender).
	const filters: EmailListFilters = {};
	for (const key of [
		'sender',
		'domain',
		'recipient',
		'recipientDomain',
		'from',
		'to',
	] as const) {
		const value = url.searchParams.get(key);
		if (value !== null) filters[key] = value;
	}

	let folders: FolderCount[] = [];
	// null means "all folders".
	let selectedFolder: string | null = null;

	if (selectedIngestionSourceId) {
		const foldersResponse = await api(
			`/archived-emails/ingestion-source/${selectedIngestionSourceId}/folders`,
			event
		);
		if (foldersResponse.ok) {
			folders = await foldersResponse.json();
		}

		// Open on the Inbox, as a mail client does. "*" is an explicit "all folders".
		if (folderParam === null) {
			selectedFolder =
				folders.find((f) => f.path.split('/').pop()?.toLowerCase() === 'inbox')?.path ??
				null;
		} else if (folderParam !== '*') {
			selectedFolder = folderParam;
		}

		const query = new URLSearchParams({ page, limit, arrange, ...filters });
		if (selectedFolder !== null) query.set('folder', selectedFolder);
		const emailsResponse = await api(
			`/archived-emails/ingestion-source/${selectedIngestionSourceId}?${query}`,
			event
		);
		const responseText = await emailsResponse.json();
		if (!emailsResponse.ok) {
			return error(
				emailsResponse.status,
				responseText.message || 'Failed to load archived emails.'
			);
		}
		archivedEmails = responseText;
	}

	return {
		ingestionSources,
		archivedEmails,
		selectedIngestionSourceId,
		folders,
		selectedFolder,
		arrange,
		filters,
	};
};
