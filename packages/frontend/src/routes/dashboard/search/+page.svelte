<script lang="ts">
	import { base } from '$app/paths';
	import type { PageData } from './$types';
	import { goto, invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import { t } from '$lib/translations';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Paperclip from 'lucide-svelte/icons/paperclip';
	import Highlighter from 'lucide-svelte/icons/highlighter';
	import SlidersHorizontal from 'lucide-svelte/icons/sliders-horizontal';
	import X from 'lucide-svelte/icons/x';
	import Search from 'lucide-svelte/icons/search';
	import SearchX from 'lucide-svelte/icons/search-x';
		import AdvancedSearchPanel from '$lib/components/search/AdvancedSearchPanel.svelte';
	import EmptyStateIcon from '$lib/components/custom/EmptyStateIcon.svelte';
	import FolderTree from '$lib/components/custom/FolderTree.svelte';
	import MailListItem from '$lib/components/custom/MailListItem.svelte';
	import ReadingPane from '$lib/components/custom/ReadingPane.svelte';
	import DeleteEmail from '$lib/components/custom/DeleteEmail.svelte';
	import Trash from 'lucide-svelte/icons/trash-2';
	import { buildFolderTree } from '$lib/folders';
	import { parseSearchTerms } from '$lib/highlight';
	import type { MatchingStrategy, SearchHit } from '@open-archiver/types';

	let { data }: { data: PageData } = $props();
	let searchResult = $derived(data.searchResult);
	let keywords = $state(data.keywords || '');
	let page = $derived(data.page);
	let error = $derived(data.error);
	let matchingStrategy: MatchingStrategy = $state(
		(data.matchingStrategy as MatchingStrategy) || 'last'
	);

	// --- Filter state, hydrated from the URL-derived load data ---
	const initial = data.filterParams ?? {};
	const csvToList = (value?: string) =>
		value
			? value
					.split(',')
					.map((v) => v.trim())
					.filter(Boolean)
			: [];
	let selectedSources = $state(csvToList(initial.sources));
	let excludedSources = $state(csvToList(initial.excludeSources));
	let from = $state(initial.from ?? '');
	let notFrom = $state(initial.notFrom ?? '');
	let to = $state(initial.to ?? '');
	let notTo = $state(initial.notTo ?? '');
	let cc = $state(initial.cc ?? '');
	let bcc = $state(initial.bcc ?? '');
	let subject = $state(initial.subject ?? '');
	let exact = $state(csvToList(initial.exact));
	let mailboxes = $state(csvToList(initial.mailboxes));
	let dateFrom = $state(initial.dateFrom ?? '');
	let dateTo = $state(initial.dateTo ?? '');
	let searchIn = $state(csvToList(initial.searchIn));
	let hasAttachments = $state(initial.hasAttachments ?? 'any');
	let sort = $state(initial.sort ?? 'relevance');
	let folder = $state(initial.folder ?? '');

	let showFilters = $state(false);
	let highlight = $state(true);
	let openEmailId = $state<string | null>(null);

	// The terms of the search that produced these results, not what is being typed now.
	const searchTerms = $derived(parseSearchTerms(data.highlightText));
	const terms = $derived(highlight ? searchTerms : []);

	const sourceTrees = $derived(
		data.sourceFolders.map((source) => ({ ...source, tree: buildFolderTree(source.folders) }))
	);
	/** The folder in scope, only meaningful together with its single source. */
	const scopeSource = $derived(data.filterParams?.folder ? data.filterParams.sources : undefined);

	// A new search or page starts with nothing open.
	$effect(() => {
		data.searchResult;
		openEmailId = null;
	});

	/** Serializes the full search state (keywords, options, filters) into URL params. */
	function buildSearchParams(
		pageNum: number,
		// Removed tags belong to the sentence they were removed from; a new one is read afresh.
		ignore = keywords === data.keywords ? data.filterParams?.ignore : undefined
	): URLSearchParams {
		const params = new URLSearchParams();
		if (keywords) params.set('keywords', keywords);
		params.set('page', String(pageNum));
		params.set('matchingStrategy', matchingStrategy);
		const setCsv = (key: string, values: string[]) => {
			if (values.length > 0) params.set(key, values.join(','));
		};
		setCsv('sources', selectedSources);
		setCsv('excludeSources', excludedSources);
		// Outlook separates names with a semicolon; commas work too.
		for (const [key, value] of Object.entries({ from, notFrom, to, notTo, cc, bcc })) {
			setCsv(key, csvToList(value.replace(/;/g, ',')));
		}
		if (subject.trim()) params.set('subject', subject.trim());
		setCsv('exact', exact);
		setCsv('mailboxes', mailboxes);
		if (dateFrom) params.set('dateFrom', dateFrom);
		if (dateTo) params.set('dateTo', dateTo);
		setCsv('searchIn', searchIn);
		if (hasAttachments === 'true' || hasAttachments === 'false') {
			params.set('hasAttachments', hasAttachments);
		}
		if (folder && selectedSources.length === 1) params.set('folder', folder);
		if (sort !== 'relevance') params.set('sort', sort);
		if (ignore) params.set('ignore', ignore);
		return params;
	}

	const buildPageUrl = (pageNum: number) => `${base}/dashboard/search?${buildSearchParams(pageNum)}`;
	const runSearch = () => goto(buildPageUrl(1), { keepFocus: true, noScroll: true });

	function removeTag(kind: string) {
		const ignore = [data.filterParams?.ignore, kind].filter(Boolean).join(',');
		goto(`${base}/dashboard/search?${buildSearchParams(1, ignore)}`, { keepFocus: true, noScroll: true });
	}

	function handleSearch(e: SubmitEvent) {
		e.preventDefault();
		runSearch();
	}

	function applyFilters(e: SubmitEvent) {
		e.preventDefault();
		showFilters = false;
		runSearch();
	}

	function setScope(sourceId: string, path: string) {
		selectedSources = sourceId ? [sourceId] : [];
		folder = path;
		if (keywords || path) runSearch();
		else goto(`${base}/dashboard/search`);
	}

	function clearSearch() {
		keywords = '';
		matchingStrategy = 'last';
		selectedSources = [];
		excludedSources = [];
		from = notFrom = to = notTo = cc = bcc = subject = '';
		exact = [];
		mailboxes = [];
		dateFrom = '';
		dateTo = '';
		searchIn = [];
		hasAttachments = 'any';
		sort = 'relevance';
		folder = '';
		showFilters = false;
		goto(`${base}/dashboard/search`);
	}

	/** A short plain-text extract around the first matching word of the body. */
	function snippetFor(hit: SearchHit): string {
		const body = (hit.body ?? '').replace(/\s+/g, ' ').trim();
		const lower = body.toLowerCase();
		const found = searchTerms
			.map((term) => lower.indexOf(term.toLowerCase()))
			.filter((i) => i >= 0);
		const start = found.length ? Math.max(0, Math.min(...found) - 30) : 0;
		return (start > 0 ? '…' : '') + body.slice(start, start + 120);
	}

	const resultUrl = (id: string) =>
		`${base}/dashboard/archived-emails/${id}` +
		(data.keywords ? `?q=${encodeURIComponent(data.keywords)}` : '');

	/** A plain click reads in the pane; narrow screens and modified clicks open the full page. */
	let deleteDialog = $state<DeleteEmail>();
	const afterDelete = async (id: string) => {
		if (openEmailId === id) openEmailId = null;
		await invalidateAll();
	};

	const openInPane = (event: MouseEvent, id: string) => {
		if (event.ctrlKey || event.metaKey || event.shiftKey || window.innerWidth < 1024) return;
		event.preventDefault();
		openEmailId = id;
	};

	const chip =
		'flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-muted';
</script>

<svelte:head>
	<title>{$t('app.search.title')} | OpenArchiver</title>
</svelte:head>

<!-- Wider than the layout's container, so three panes fit. -->
<div class="lg:-mt-6 lg:ml-[calc(50%-48vw)] lg:w-[96vw]">
	<form onsubmit={handleSearch} class="space-y-2">
		<div class="flex flex-wrap items-center gap-2">
			<select
				class="bg-background h-10 max-w-56 rounded-md border px-2 text-sm"
				aria-label={$t('app.search_view.scope')}
				value={folder && selectedSources.length === 1
					? `${selectedSources[0]}|${folder}`
					: ''}
				onchange={(e) => {
					const [id, ...path] = e.currentTarget.value.split('|');
					setScope(id, path.join('|'));
				}}
			>
				<option value="">{$t('app.search_view.all_folders')}</option>
				{#each data.sourceFolders as source (source.id)}
					<optgroup label={source.name}>
						{#each source.folders.filter((f) => f.path) as f (f.path)}
							<option value={`${source.id}|${f.path}`}
								>{f.path.replace(/^Top of [^/]+\//, '')}</option
							>
						{/each}
					</optgroup>
				{/each}
			</select>
			<Input
				type="search"
				name="keywords"
				placeholder={$t('app.search.placeholder')}
				class="h-10 min-w-48 flex-1"
				bind:value={keywords}
			/>
			<Button type="submit" class="h-10 cursor-pointer">
				<Search class="h-4 w-4" />
				{$t('app.search.search_button')}
			</Button>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				class="{chip} {hasAttachments === 'true' ? 'bg-accent font-semibold' : ''}"
				aria-pressed={hasAttachments === 'true'}
				onclick={() => {
					hasAttachments = hasAttachments === 'true' ? 'any' : 'true';
					runSearch();
				}}
			>
				<Paperclip class="h-4 w-4" />
				{$t('app.search_view.has_attachments')}
			</button>
			<button
				type="button"
				class="{chip} {highlight ? 'bg-accent font-semibold' : ''}"
				aria-pressed={highlight}
				onclick={() => (highlight = !highlight)}
			>
				<Highlighter class="h-4 w-4" />
				{$t('app.search_view.highlight')}
			</button>
			<button
				type="button"
				class="{chip} {showFilters ? 'bg-accent font-semibold' : ''}"
				aria-haspopup="dialog"
				aria-expanded={showFilters}
				onclick={() => (showFilters = true)}
			>
				<SlidersHorizontal class="h-4 w-4" />
				{$t('app.search_view.filters')}
			</button>
			<button type="button" class={chip} onclick={clearSearch}>
				<X class="h-4 w-4" />
				{$t('app.search_view.close')}
			</button>
		</div>
		{#if searchResult?.understood?.length}
			<div class="flex flex-wrap items-center gap-2" role="group">
				<span class="text-muted-foreground text-sm"
					>{$t('app.search_view.understood')}</span
				>
				{#each searchResult.understood as part (part.kind + part.value)}
					{@const label = `${$t(`app.search_view.part_${part.kind}` as never)}${
						part.kind === 'attachment' ? '' : `: ${part.value}`
					}`}
					<button
						type="button"
						class="{chip} bg-accent"
						title={$t('app.search_view.remove_part')}
						aria-label="{$t('app.search_view.remove_part')}: {label}"
						onclick={() => removeTag(part.kind)}
					>
						{label}
						<X class="h-3 w-3" />
					</button>
				{/each}
			</div>
		{/if}
		{#if searchResult?.semantic && data.semanticStatus?.enabled}
			{#if searchResult.semantic === 'unavailable'}
				<p class="text-destructive text-sm" role="status">
					{$t('app.search_view.meaning_unavailable')}
				</p>
			{:else if data.semanticStatus.done < data.semanticStatus.total}
				<p class="text-muted-foreground text-sm" role="status">
					{$t('app.search_view.meaning_progress', {
						done: data.semanticStatus.done,
						total: data.semanticStatus.total,
					} as never)}
				</p>
			{/if}
		{/if}
	</form>

	{#if error}
		<Alert.Root variant="destructive" class="mt-3">
			<CircleAlertIcon class="size-4" />
			<Alert.Title>{$t('app.search.error')}</Alert.Title>
			<Alert.Description>{error}</Alert.Description>
		</Alert.Root>
	{/if}

	<div
		class="mt-3 grid gap-3 lg:h-[calc(100vh-13rem)] lg:min-h-[32rem] lg:grid-cols-[14rem_minmax(18rem,26rem)_minmax(0,1fr)]"
	>
		<nav
			class="hidden min-h-0 overflow-auto rounded-md border p-2 lg:block"
			aria-label={$t('app.archived_emails_page.folders')}
		>
			{#each sourceTrees as source (source.id)}
				<p class="truncate px-2 py-1.5 text-sm font-semibold" title={source.name}>
					{source.name}
				</p>
				<FolderTree
					nodes={source.tree}
					selected={scopeSource === source.id
						? (data.filterParams?.folder ?? null)
						: null}
					onSelect={(path) => setScope(source.id, path)}
				/>
			{/each}
		</nav>

		<section class="flex min-h-0 flex-col rounded-md border">
			{#if searchResult && searchResult.total > 0}
				<div class="flex items-center justify-between gap-2 border-b px-3 py-2">
					<span class="text-sm font-semibold"
						>{$t('app.search_view.results')}
						<span class="text-muted-foreground font-normal">{searchResult.total}</span
						></span
					>
					<select
						class="bg-background rounded-md border px-2 py-1 text-sm"
						aria-label={$t('app.search_view.sort')}
						bind:value={sort}
						onchange={runSearch}
					>
						<option value="relevance">{$t('app.search_view.by_relevance')}</option>
						<option value="date_desc">{$t('app.search_view.newest')}</option>
						<option value="date_asc">{$t('app.search_view.oldest')}</option>
					</select>
				</div>
				<ul class="min-h-0 flex-1 overflow-auto">
					{#each searchResult.hits as hit (hit.id)}
						<li
							class="group relative border-b {openEmailId === hit.id
								? 'bg-accent'
								: 'hover:bg-muted'}"
						>
							<a
								class="block px-3 py-2 text-sm"
								href={resultUrl(hit.id)}
								aria-current={openEmailId === hit.id}
								onclick={(event) => openInPane(event, hit.id)}
							>
								<MailListItem
									sender={hit.fromName || hit.from}
									subject={hit.subject}
									date={hit.timestamp}
									snippet={snippetFor(hit)}
									folder={hit.path?.split('/').pop() ?? ''}
									attachments={(hit.attachments ?? []).map((a) =>
										a.removed
											? $t('app.attachments.removed_name', {
													name: a.filename,
												} as never)
											: a.filename
									)}
									hasAttachments={hit.hasAttachments}
									{terms}
								/>
							</a>
							<button
								type="button"
								class="bg-background text-muted-foreground hover:text-destructive absolute top-1 right-2 cursor-pointer rounded-md border p-1 opacity-0 shadow-sm group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
								title={$t('app.archived_emails_page.delete_one')}
								aria-label="{$t(
									'app.archived_emails_page.delete_one'
								)}: {hit.subject}"
								onclick={() => deleteDialog?.ask(hit.id, hit.subject)}
							>
								<Trash class="h-4 w-4" />
							</button>
						</li>
					{/each}
				</ul>
				{#if searchResult.total > searchResult.limit}
					<div class="flex items-center justify-between border-t px-3 py-2 text-sm">
						<Button
							variant="outline"
							size="sm"
							disabled={page <= 1}
							onclick={() => goto(buildPageUrl(page - 1), { noScroll: true })}
						>
							<ChevronLeft class="h-4 w-4" />
							{$t('app.search.prev')}
						</Button>
						<span class="text-muted-foreground"
							>{page} / {Math.ceil(searchResult.total / searchResult.limit)}</span
						>
						<Button
							variant="outline"
							size="sm"
							disabled={page * searchResult.limit >= searchResult.total}
							onclick={() => goto(buildPageUrl(page + 1), { noScroll: true })}
						>
							{$t('app.search.next')}
							<ChevronRight class="h-4 w-4" />
						</Button>
					</div>
				{/if}
			{:else if searchResult}
				<EmptyStateIcon
					icon={SearchX}
					header={$t('app.search.no_results_title')}
					text={$t('app.search.no_results_text')}
					buttonText={$t('app.search.clear_search')}
					click={clearSearch}
				/>
			{:else if !error}
				<EmptyStateIcon
					icon={Search}
					header={$t('app.search.search_prompt_title')}
					text={$t('app.search.search_prompt_text')}
				/>
			{/if}
		</section>

		<div class="hidden min-h-0 lg:block">
			<ReadingPane emailId={openEmailId} {terms} />
		</div>
	</div>
</div>

<Dialog.Root bind:open={showFilters}>
	<Dialog.Content
		class="data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 top-0 right-0 left-auto flex h-dvh w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 p-0 sm:max-w-md"
	>
		<form onsubmit={applyFilters} class="flex min-h-0 flex-1 flex-col">
			<div class="border-b px-4 py-4">
				<Dialog.Title>{$t('app.search_view.filters')}</Dialog.Title>
			</div>
			<div class="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
				<label class="flex items-center justify-between gap-2 text-sm font-medium">
					{$t('app.search.search_options')}
					<select
						class="bg-background rounded-md border px-2 py-1"
						bind:value={matchingStrategy}
					>
						<option value="last">{$t('app.search.strategy_fuzzy')}</option>
						<option value="all">{$t('app.search.strategy_verbatim')}</option>
						<option value="frequency">{$t('app.search.strategy_frequency')}</option>
					</select>
				</label>
				<AdvancedSearchPanel
					availableSources={data.ingestionSources}
					bind:selectedSources
					bind:excludedSources
					bind:from
					bind:notFrom
					bind:to
					bind:notTo
					bind:cc
					bind:bcc
					bind:subject
					bind:exact
					bind:mailboxes
					bind:dateFrom
					bind:dateTo
					bind:searchIn
					bind:hasAttachments
				/>
			</div>
			<div class="border-t p-4">
				<Button type="submit" class="w-full cursor-pointer">
					{$t('app.search.search_button')}
				</Button>
			</div>
		</form>
	</Dialog.Content>
</Dialog.Root>

<DeleteEmail bind:this={deleteDialog} onDeleted={afterDelete} />
