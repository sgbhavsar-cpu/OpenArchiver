<script lang="ts">
	import type { PageData } from './$types';
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { goto, invalidateAll } from '$app/navigation';
	import { t } from '$lib/translations';
	import * as Pagination from '$lib/components/ui/pagination/index.js';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import { api } from '$lib/api.client';
	import { setAlert } from '$lib/components/custom/alert/alert-state.svelte';
	import type { PaginatedArchivedEmails, SelectableEmail } from '@open-archiver/types';
	import { formatDateTimeStore } from '$lib/stores/dateFormat.store';
	import FolderTree from '$lib/components/custom/FolderTree.svelte';
	import ReadingPane from '$lib/components/custom/ReadingPane.svelte';
	import { buildFolderTree } from '$lib/folders';
	import MailListItem from '$lib/components/custom/MailListItem.svelte';
	import { dateGroup, groupEmails, type MailGroup } from '$lib/mailGroups';
	import { deleteEmails } from '$lib/deleteEmails';
	import { tick } from 'svelte';
	import DeleteEmail from '$lib/components/custom/DeleteEmail.svelte';
	import Trash from 'lucide-svelte/icons/trash-2';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import ChevronsDownUp from 'lucide-svelte/icons/chevrons-down-up';
	import ChevronsUpDown from 'lucide-svelte/icons/chevrons-up-down';
	import X from 'lucide-svelte/icons/x';
	import type { EmailArrangement } from '@open-archiver/types';

	let { data }: { data: PageData } = $props();

	let ingestionSources = $derived(data.ingestionSources);
	let archivedEmails = $state<PaginatedArchivedEmails>(data.archivedEmails);
	let selectedIngestionSourceId = $derived(data.selectedIngestionSourceId);

	let selectedIds = $state<string[]>([]);
	let openEmailId = $state<string | null>(null);

	const folderTree = $derived(buildFolderTree(data.folders));
	const selectedFolder = $derived(data.selectedFolder);
	const totalInSource = $derived(data.folders.reduce((sum, f) => sum + f.count, 0));

	const arrangements: EmailArrangement[] = [
		'date_desc',
		'date_asc',
		'sender',
		'domain',
		'recipient',
		'recipient_domain',
		'subject',
	];
	const filterKeys = ['sender', 'domain', 'recipient', 'recipientDomain', 'from', 'to'] as const;

	let collapsed = $state<string[]>([]);
	const groupLabels = $derived({
		today: $t('app.archived_emails_page.today'),
		yesterday: $t('app.archived_emails_page.yesterday'),
		lastWeek: $t('app.archived_emails_page.last_week'),
		earlierThisMonth: $t('app.archived_emails_page.earlier_this_month'),
		lastMonth: $t('app.archived_emails_page.last_month'),
		noSender: $t('app.analysis.no_sender'),
		noRecipient: $t('app.archived_emails_page.no_recipient'),
		noSubject: $t('app.archived_emails_page.no_subject'),
	});
	const groups = $derived(groupEmails(archivedEmails.items, data.arrange, groupLabels));
	/** Collapse all on a long list: every group of every page, not just the ones on screen. */
	let overview = $state(false);
	let pendingGroup: string | null = null;
	let list = $state<HTMLUListElement>();
	// Another page, folder or arrangement starts with every group open.
	$effect(() => {
		data.archivedEmails;
		collapsed = [];
		overview = false;
	});

	// In sent mail the sender is always the mailbox owner, so rows name the recipient instead.
	const showRecipient = (email: PaginatedArchivedEmails['items'][number]) =>
		data.arrange.startsWith('recipient') ||
		/(^|\/)sent( items| mail)?(\/|$)/i.test(email.path ?? '');
	const rowName = (email: PaginatedArchivedEmails['items'][number]) => {
		if (!showRecipient(email)) return email.senderName || email.senderEmail;
		const first = email.recipients[0];
		const more = email.recipients.length > 1 ? ` +${email.recipients.length - 1}` : '';
		const name = first?.name || first?.email || $t('app.archived_emails_page.no_recipient');
		return `${$t('app.archived_emails_page.to_prefix')} ${name}${more}`;
	};

	/** List URL for the current source, keeping the arrangement and filters. */
	const listUrl = (
		folder: string | null,
		page = 1,
		{ arrange = data.arrange, filters = data.filters } = {}
	) => {
		const params = new URLSearchParams({
			ingestionSourceId: selectedIngestionSourceId ?? '',
			folder: folder ?? '*',
			page: String(page),
			limit: String(archivedEmails.limit),
			arrange,
			...filters,
		});
		return `/dashboard/archived-emails?${params}`;
	};

	const handleFolderChange = (folder: string | null) => {
		selectedIds = [];
		openEmailId = null;
		goto(listUrl(folder), { keepFocus: true, noScroll: true });
	};

	/** A plain click reads in the pane; narrow screens and modified clicks open the full page. */
	const openInPane = (event: MouseEvent, id: string) => {
		if (event.ctrlKey || event.metaKey || event.shiftKey || window.innerWidth < 1024) return;
		event.preventDefault();
		openEmailId = id;
	};
	let isBulkDeleteDialogOpen = $state(false);
	let isBulkDeleting = $state(false);

	// Keep archivedEmails in sync with navigation; preserve selectedIds across
	// pages but reset when the source changes.
	let previousSourceId = $state(data.selectedIngestionSourceId);
	$effect(() => {
		archivedEmails = data.archivedEmails;
		if (data.selectedIngestionSourceId !== previousSourceId) {
			selectedIds = [];
			openEmailId = null;
			previousSourceId = data.selectedIngestionSourceId;
		}
	});

	const allEmailIds = $derived(archivedEmails.items.map((e) => e.id));
	const allCurrentPageSelected = $derived(
		allEmailIds.length > 0 && allEmailIds.every((id) => selectedIds.includes(id))
	);
	const someCurrentPageSelected = $derived(allEmailIds.some((id) => selectedIds.includes(id)));

	const handleSourceChange = (value: string | undefined) => {
		if (value) {
			goto(`/dashboard/archived-emails?ingestionSourceId=${value}`);
		}
	};

	const selected = $derived(new Set(selectedIds));
	const select = (ids: string[], on: boolean) => {
		const change = new Set(ids);
		const kept = selectedIds.filter((id) => !change.has(id));
		selectedIds = on ? [...kept, ...ids] : kept;
	};

	// A selection must not outlive the list it was made from, or hidden emails get deleted.
	const listScope = $derived(
		JSON.stringify([selectedIngestionSourceId, selectedFolder, data.filters])
	);
	let previousScope = $state<string | null>(null);
	$effect(() => {
		if (previousScope !== null && previousScope !== listScope) selectedIds = [];
		previousScope = listScope;
	});

	/** Every email the list matches, fetched the first time a selection reaches past the page. */
	const selectionKey = $derived(JSON.stringify([listScope, data.arrange, archivedEmails.total]));
	let selection = $state.raw<{ key: string; rows: SelectableEmail[] } | null>(null);
	let loadingSelection = $state(false);
	const everyEmail = $derived(selection?.key === selectionKey ? selection.rows : null);
	const everyEmailSelected = $derived(
		everyEmail !== null && everyEmail.every((row) => selected.has(row.id))
	);
	const groupName = (row: SelectableEmail, key: string) => {
		if (data.arrange === 'sender') return row.name || key || groupLabels.noSender;
		if (data.arrange === 'recipient') return row.name || key || groupLabels.noRecipient;
		if (data.arrange === 'domain') return key || groupLabels.noSender;
		if (data.arrange === 'recipient_domain') return key || groupLabels.noRecipient;
		if (data.arrange === 'subject') {
			return (row.name ?? '').replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '') || groupLabels.noSubject;
		}
		return key;
	};
	/** Every group in list order, with where each one starts. */
	const allGroups = $derived.by(() => {
		if (!everyEmail) return null;
		const byDate = data.arrange === 'date_desc' || data.arrange === 'date_asc';
		const now = new Date();
		const map = new Map<string, { key: string; label: string; start: number; ids: string[] }>();
		everyEmail.forEach((row, start) => {
			const key = byDate ? dateGroup(new Date(row.sentAt), now, groupLabels) : (row.key ?? '');
			const group = map.get(key);
			if (group) group.ids.push(row.id);
			else map.set(key, { key, label: groupName(row, key), start, ids: [row.id] });
		});
		return map;
	});

	const collapseAll = async () => {
		if (archivedEmails.total <= archivedEmails.limit) {
			collapsed = groups.map((group) => group.key);
		} else if (await loadEveryEmail()) {
			overview = true;
			if (list) list.scrollTop = 0;
		}
	};
	const expandAll = () => {
		overview = false;
		collapsed = [];
	};

	/** Opens the page on which a group starts and brings its heading to the top. */
	const openGroup = async (key: string, start: number) => {
		const page = Math.floor(start / archivedEmails.limit) + 1;
		pendingGroup = key;
		expandAll();
		if (page !== archivedEmails.page) {
			await goto(listUrl(selectedFolder, page), { keepFocus: true, noScroll: true });
		}
		await tick();
		const heading = list?.querySelector(`[data-group="${CSS.escape(pendingGroup ?? '')}"]`);
		if (list && heading) {
			list.scrollTop = 0;
			list.scrollTop = heading.getBoundingClientRect().top - list.getBoundingClientRect().top;
		}
		pendingGroup = null;
	};

	const loadEveryEmail = async (): Promise<boolean> => {
		if (everyEmail) return true;
		const key = selectionKey;
		const query = new URLSearchParams({ arrange: data.arrange, ...data.filters });
		if (selectedFolder !== null) query.set('folder', selectedFolder);
		loadingSelection = true;
		try {
			const res = await api(
				`/archived-emails/ingestion-source/${selectedIngestionSourceId}/selection?${query}`
			);
			const body = await res.json();
			if (!res.ok) throw new Error(body.message);
			selection = { key, rows: body };
			// The list may have changed while this was loading.
			return key === selectionKey;
		} catch (e) {
			setAlert({
				type: 'error',
				title: $t('app.archived_emails_page.select_error_title'),
				message: e instanceof Error ? e.message : String(e),
				duration: 5000,
				show: true,
			});
			return false;
		} finally {
			loadingSelection = false;
		}
	};

	const selectEverything = async () => {
		if (await loadEveryEmail()) select(everyEmail!.map((row) => row.id), true);
	};

	/** True when the page is known to hold the whole group. */
	const isWholeGroup = (group: MailGroup, index: number) => {
		const size = archivedEmails.groupCounts?.[group.key];
		if (size !== undefined) return size === group.emails.length;
		const { page, limit, total } = archivedEmails;
		return (index > 0 || page === 1) && (index < groups.length - 1 || page * limit >= total);
	};

	const groupState = (group: MailGroup, index: number) => {
		const onPage = group.emails.map((email) => email.id);
		const known = allGroups?.get(group.key)?.ids ?? (isWholeGroup(group, index) ? onPage : null);
		if (known && known.every((id) => selected.has(id))) return true;
		return (known ?? onPage).some((id) => selected.has(id)) ? 'indeterminate' : false;
	};

	const selectGroup = async (group: MailGroup, index: number, on: boolean) => {
		let ids = group.emails.map((email) => email.id);
		if (!isWholeGroup(group, index)) {
			if (!(await loadEveryEmail())) return;
			ids = allGroups?.get(group.key)?.ids ?? ids;
		}
		select(ids, on);
	};

	let deletedCount = $state(0);
	let deleteTotal = $state(0);
	let stopRequested = false;

	let deleteDialog = $state<DeleteEmail>();
	const afterDelete = async (id: string) => {
		selectedIds = selectedIds.filter((other) => other !== id);
		if (openEmailId === id) openEmailId = null;
		selection = null;
		await invalidateAll();
	};

	const confirmBulkDelete = async () => {
		const ids = [...selectedIds];
		let result = { done: new Set<string>(), failed: 0, message: '' };
		isBulkDeleting = true;
		stopRequested = false;
		deletedCount = 0;
		deleteTotal = ids.length;
		try {
			result = await deleteEmails(
				ids,
				(deleted) => (deletedCount = deleted),
				() => stopRequested
			);
		} finally {
			const { done, failed, message } = result;
			selectedIds = selectedIds.filter((id) => !done.has(id));
			selection = null;
			if (openEmailId && done.has(openEmailId)) openEmailId = null;
			isBulkDeleting = false;
			isBulkDeleteDialogOpen = false;
			if (failed) {
				setAlert({
					type: 'error',
					title: $t('app.archived_emails_page.delete_error_title'),
					message: `${failed}: ${message}`,
					duration: 5000,
					show: true,
				});
			}
			await goto(listUrl(selectedFolder), { invalidateAll: true });
		}
	};
</script>

<svelte:head>
	<title>{$t('app.archived_emails_page.title')} - OpenArchiver</title>
</svelte:head>

<div class="lg:ml-[calc(50%-48vw)] lg:w-[96vw]">
<div class="mb-4 flex items-center justify-between">
	<div class="flex items-center gap-4">
		<h1 class="text-2xl font-bold">{$t('app.archived_emails_page.header')}</h1>
		{#if selectedIds.length > 0}
			<Button variant="destructive" onclick={() => (isBulkDeleteDialogOpen = true)}>
				{$t('app.archived_emails_page.delete_selected')} ({selectedIds.length})
			</Button>
		{/if}
	</div>
	{#if ingestionSources.length > 0}
		<div class="w-fit min-w-48">
			<Select.Root
				type="single"
				onValueChange={handleSourceChange}
				value={selectedIngestionSourceId}
			>
				<Select.Trigger class="w-full">
					<span
						>{selectedIngestionSourceId
							? ingestionSources.find((s) => s.id === selectedIngestionSourceId)?.name
							: $t('app.archived_emails_page.select_ingestion_source')}</span
					>
				</Select.Trigger>
				<Select.Content>
					{#each ingestionSources as source}
						<Select.Item value={source.id}>{source.name}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
	{/if}
</div>

<div
	class="grid gap-3 lg:h-[calc(100vh-13rem)] lg:min-h-[32rem] lg:grid-cols-[14rem_minmax(18rem,24rem)_minmax(0,1fr)]"
>
	<nav
		class="max-h-60 overflow-auto rounded-md border p-2 lg:max-h-none"
		aria-label={$t('app.archived_emails_page.folders')}
	>
		<button
			type="button"
			class="flex w-full cursor-pointer justify-between rounded-md px-2 py-1.5 text-left text-sm {selectedFolder ===
			null
				? 'bg-accent font-semibold'
				: 'hover:bg-muted'}"
			onclick={() => handleFolderChange(null)}
		>
			<span>{$t('app.archived_emails_page.all_folders')}</span>
			<span class="text-muted-foreground text-xs">{totalInSource}</span>
		</button>
		<FolderTree nodes={folderTree} selected={selectedFolder} onSelect={handleFolderChange} />
	</nav>

	<div class="flex min-h-0 flex-col rounded-md border">
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-2">
			<Checkbox
				id="select-all-emails"
				onCheckedChange={(checked) => select(allEmailIds, checked === true)}
				checked={allCurrentPageSelected}
				indeterminate={!allCurrentPageSelected && someCurrentPageSelected}
			/>
			<label for="select-all-emails" class="cursor-pointer text-xs">
				{archivedEmails.total > archivedEmails.limit
					? $t('app.archived_emails_page.select_page')
					: $t('app.archived_emails_page.select_all')}
			</label>
			<span class="text-muted-foreground flex-1 text-xs">{archivedEmails.total}</span>
			<label class="text-muted-foreground flex items-center gap-1.5 text-xs">
				{$t('app.archived_emails_page.arrange_by')}
				<select
					class="bg-background text-foreground rounded-md border px-1.5 py-1"
					value={data.arrange}
					onchange={(e) =>
						goto(
							listUrl(selectedFolder, 1, {
								arrange: e.currentTarget.value as EmailArrangement,
							}),
							{ keepFocus: true, noScroll: true }
						)}
				>
					{#each arrangements as option (option)}
						<option value={option}>{$t(`app.archived_emails_page.arrange_${option}`)}</option>
					{/each}
				</select>
			</label>
			<div class="flex">
				<button
					type="button"
					class="hover:bg-muted cursor-pointer rounded-md p-1 disabled:cursor-default disabled:opacity-40"
					title={$t('app.archived_emails_page.expand_all')}
					aria-label={$t('app.archived_emails_page.expand_all')}
					disabled={!overview && collapsed.length === 0}
					onclick={expandAll}
				>
					<ChevronsUpDown class="h-4 w-4" />
				</button>
				<button
					type="button"
					class="hover:bg-muted cursor-pointer rounded-md p-1 disabled:cursor-default disabled:opacity-40"
					title={$t('app.archived_emails_page.collapse_all')}
					aria-label={$t('app.archived_emails_page.collapse_all')}
					disabled={overview ||
						loadingSelection ||
						(archivedEmails.total <= archivedEmails.limit &&
							groups.every((group) => collapsed.includes(group.key)))}
					onclick={collapseAll}
				>
					<ChevronsDownUp class="h-4 w-4" />
				</button>
			</div>
		</div>
		{#if archivedEmails.total > archivedEmails.limit || selectedIds.length > 0}
			<div class="flex flex-wrap items-center gap-x-3 border-b px-3 py-1.5 text-xs">
				{#if archivedEmails.total > archivedEmails.limit && !everyEmailSelected}
					<button
						type="button"
						class="text-primary cursor-pointer font-medium hover:underline disabled:opacity-50"
						disabled={loadingSelection}
						onclick={selectEverything}
					>
						{$t('app.archived_emails_page.select_all_matching', {
							count: archivedEmails.total,
						} as any)}
					</button>
				{/if}
				{#if selectedIds.length > 0}
					<span class="text-muted-foreground">
						{$t('app.archived_emails_page.selected_count', {
							count: selectedIds.length,
						} as any)}
					</span>
					<button
						type="button"
						class="text-primary cursor-pointer font-medium hover:underline"
						onclick={() => (selectedIds = [])}
					>
						{$t('app.archived_emails_page.clear_selection')}
					</button>
				{/if}
			</div>
		{/if}
		{#if filterKeys.some((key) => data.filters[key] !== undefined)}
			<div class="flex flex-wrap gap-1.5 border-b px-3 py-2">
				{#each filterKeys as key (key)}
					{#if data.filters[key] !== undefined}
						{@const rest = Object.fromEntries(
							Object.entries(data.filters).filter(([name]) => name !== key)
						)}
						<a
							class="hover:bg-muted flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs"
							href={listUrl(selectedFolder, 1, { filters: rest })}
							title={$t('app.analysis.clear')}
						>
							{$t(`app.archived_emails_page.filter_${key}`)}:
							{data.filters[key] ||
								$t(
									key.startsWith('recipient')
										? 'app.archived_emails_page.no_recipient'
										: 'app.analysis.no_sender'
								)}
							<X class="h-3 w-3" />
						</a>
					{/if}
				{/each}
			</div>
		{/if}
		<ul bind:this={list} class="min-h-0 flex-1 overflow-auto">
			{#if overview && allGroups}
				{#each [...allGroups.values()] as group (group.key)}
					{@const picked = group.ids.filter((id) => selected.has(id)).length}
					<li class="flex items-center border-b pl-3">
						<Checkbox
							aria-label={$t('app.archived_emails_page.select_group', {
								name: group.label,
							} as any)}
							checked={picked === group.ids.length}
							indeterminate={picked > 0 && picked < group.ids.length}
							onCheckedChange={(checked) => select(group.ids, checked === true)}
						/>
						<button
							type="button"
							class="hover:bg-muted flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-3 py-1.5 text-left text-xs font-semibold"
							aria-expanded="false"
							onclick={() => openGroup(group.key, group.start)}
						>
							<ChevronDown class="h-3.5 w-3.5 shrink-0 -rotate-90" />
							<span class="truncate">{group.label}</span>
							<span class="text-muted-foreground font-normal">{group.ids.length}</span>
						</button>
					</li>
				{/each}
			{:else}
			{#each groups as group, index (group.key)}
				{@const open = !collapsed.includes(group.key)}
				{@const groupChecked = groupState(group, index)}
				<li
					class="bg-background sticky top-0 z-10 flex items-center border-b pl-3"
					data-group={group.key}
				>
					<Checkbox
						aria-label={$t('app.archived_emails_page.select_group', {
							name: group.label,
						} as any)}
						disabled={loadingSelection}
						checked={groupChecked === true}
						indeterminate={groupChecked === 'indeterminate'}
						onCheckedChange={(checked) => selectGroup(group, index, checked === true)}
					/>
					<button
						type="button"
						class="hover:bg-muted flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-3 py-1.5 text-left text-xs font-semibold"
						aria-expanded={open}
						onclick={() =>
							(collapsed = open
								? [...collapsed, group.key]
								: collapsed.filter((key) => key !== group.key))}
					>
						<ChevronDown class="h-3.5 w-3.5 shrink-0 {open ? '' : '-rotate-90'}" />
						<span class="truncate">{group.label}</span>
						{#if archivedEmails.groupCounts}
							<span class="text-muted-foreground font-normal">
								{archivedEmails.groupCounts[group.key]}
							</span>
						{/if}
					</button>
				</li>
				{#each open ? group.emails : [] as email (email.id)}
				<li
					class="group relative flex items-start gap-3 border-b px-3 py-2 text-sm {openEmailId === email.id
						? 'bg-accent'
						: 'hover:bg-muted'}"
				>
					<Checkbox
						class="mt-0.5"
						checked={selected.has(email.id)}
						onCheckedChange={(checked) => select([email.id], checked === true)}
					/>
					<a
						class="block min-w-0 flex-1"
						href={`/dashboard/archived-emails/${email.id}`}
						aria-current={openEmailId === email.id}
						onclick={(event) => openInPane(event, email.id)}
					>
						<MailListItem
							sender={rowName(email)}
							subject={email.subject}
							date={email.sentAt}
							hasAttachments={email.hasAttachments}
						/>
					</a>
					<button
						type="button"
						class="bg-background text-muted-foreground hover:text-destructive absolute right-2 top-1 cursor-pointer rounded-md border p-1 opacity-0 shadow-sm focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
						title={$t('app.archived_emails_page.delete_one')}
						aria-label="{$t('app.archived_emails_page.delete_one')}: {email.subject}"
						onclick={() => deleteDialog?.ask(email.id, email.subject)}
					>
						<Trash class="h-4 w-4" />
					</button>
				</li>
				{/each}
			{:else}
				<li class="text-muted-foreground p-4 text-center text-sm">
					{$t('app.archived_emails_page.no_emails_found')}
				</li>
			{/each}
			{/if}
		</ul>
	</div>

	<div class="hidden min-h-0 lg:block">
		<ReadingPane emailId={openEmailId} />
	</div>
</div>

{#if archivedEmails.total > archivedEmails.limit && !overview}
	<div class="mt-4">
		<Pagination.Root
			count={archivedEmails.total}
			perPage={archivedEmails.limit}
			page={archivedEmails.page}
		>
			{#snippet children({ pages, currentPage })}
				<Pagination.Content>
					<Pagination.Item>
						<a
							href={listUrl(selectedFolder, currentPage - 1)}
						>
							<Pagination.PrevButton>
								<ChevronLeft class="h-4 w-4" />
								<span class="hidden sm:block"
									>{$t('app.archived_emails_page.prev')}</span
								>
							</Pagination.PrevButton>
						</a>
					</Pagination.Item>
					{#each pages as page (page.key)}
						{#if page.type === 'ellipsis'}
							<Pagination.Item>
								<Pagination.Ellipsis />
							</Pagination.Item>
						{:else}
							<Pagination.Item>
								<a
									href={listUrl(selectedFolder, page.value)}
								>
									<Pagination.Link {page} isActive={currentPage === page.value}>
										{page.value}
									</Pagination.Link>
								</a>
							</Pagination.Item>
						{/if}
					{/each}
					<Pagination.Item>
						<a
							href={listUrl(selectedFolder, currentPage + 1)}
						>
							<Pagination.NextButton>
								<span class="hidden sm:block"
									>{$t('app.archived_emails_page.next')}</span
								>
								<ChevronRight class="h-4 w-4" />
							</Pagination.NextButton>
						</a>
					</Pagination.Item>
				</Pagination.Content>
			{/snippet}
		</Pagination.Root>
	</div>
{/if}

</div>

<!-- Bulk delete confirmation -->
<Dialog.Root
	bind:open={isBulkDeleteDialogOpen}
	onOpenChange={(open) => {
		if (!open && isBulkDeleting) stopRequested = true;
	}}
>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>
				{$t('app.archived_emails_page.bulk_delete_confirmation_title', {
					count: selectedIds.length,
				} as any)}
			</Dialog.Title>
			<Dialog.Description>
				{$t('app.archived_emails_page.bulk_delete_confirmation_description')}
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer class="sm:justify-start">
			<Button
				type="button"
				variant="destructive"
				onclick={confirmBulkDelete}
				disabled={isBulkDeleting}
			>
				{#if isBulkDeleting}
					{$t('app.archived_emails_page.deleting')} {deletedCount} / {deleteTotal}
				{:else}
					{$t('app.archived_emails_page.confirm')}
				{/if}
			</Button>
			<Dialog.Close>
				<Button type="button" variant="secondary">
					{isBulkDeleting
						? $t('app.archived_emails_page.stop')
						: $t('app.archived_emails_page.cancel')}
				</Button>
			</Dialog.Close>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<DeleteEmail bind:this={deleteDialog} onDeleted={afterDelete} />
