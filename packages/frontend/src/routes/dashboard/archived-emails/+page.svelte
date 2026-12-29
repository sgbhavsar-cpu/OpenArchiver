<script lang="ts">
	import type { PageData } from './$types';
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { goto } from '$app/navigation';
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
	const filterKeys = ['sender', 'domain', 'from', 'to'] as const;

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
	// Another page, folder or arrangement starts with every group open.
	$effect(() => {
		data.archivedEmails;
		collapsed = [];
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
	const idsByGroup = $derived.by(() => {
		if (!everyEmail) return null;
		const byDate = data.arrange === 'date_desc' || data.arrange === 'date_asc';
		const now = new Date();
		const map = new Map<string, string[]>();
		for (const row of everyEmail) {
			const key = byDate ? dateGroup(new Date(row.sentAt), now, groupLabels) : (row.key ?? '');
			const ids = map.get(key);
			if (ids) ids.push(row.id);
			else map.set(key, [row.id]);
		}
		return map;
	});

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
		const known = idsByGroup?.get(group.key) ?? (isWholeGroup(group, index) ? onPage : null);
		if (known && known.every((id) => selected.has(id))) return true;
		return (known ?? onPage).some((id) => selected.has(id)) ? 'indeterminate' : false;
	};

	const selectGroup = async (group: MailGroup, index: number, on: boolean) => {
		let ids = group.emails.map((email) => email.id);
		if (!isWholeGroup(group, index)) {
			if (!(await loadEveryEmail())) return;
			ids = idsByGroup?.get(group.key) ?? ids;
		}
		select(ids, on);
	};

	let deletedCount = $state(0);
	let deleteTotal = $state(0);
	let stopRequested = false;

	const confirmBulkDelete = async () => {
		const ids = [...selectedIds];
		const done = new Set<string>();
		let failed = 0;
		let failedInARow = 0;
		let message = '';
		isBulkDeleting = true;
		stopRequested = false;
		deletedCount = 0;
		deleteTotal = ids.length;
		try {
			for (const id of ids) {
				if (stopRequested) break;
				const res = await api(`/archived-emails/${id}`, { method: 'DELETE' });
				if (res.ok) {
					done.add(id);
					deletedCount++;
					failedInARow = 0;
					continue;
				}
				const body = await res.json().catch(() => ({}));
				message = body.message || res.statusText;
				failed++;
				// One held email is skipped; a run of failures means nothing will work.
				if (++failedInARow === 5) break;
			}
		} finally {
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
					disabled={collapsed.length === 0}
					onclick={() => (collapsed = [])}
				>
					<ChevronsUpDown class="h-4 w-4" />
				</button>
				<button
					type="button"
					class="hover:bg-muted cursor-pointer rounded-md p-1 disabled:cursor-default disabled:opacity-40"
					title={$t('app.archived_emails_page.collapse_all')}
					aria-label={$t('app.archived_emails_page.collapse_all')}
					disabled={groups.every((group) => collapsed.includes(group.key))}
					onclick={() => (collapsed = groups.map((group) => group.key))}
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
							{data.filters[key] || $t('app.analysis.no_sender')}
							<X class="h-3 w-3" />
						</a>
					{/if}
				{/each}
			</div>
		{/if}
		<ul class="min-h-0 flex-1 overflow-auto">
			{#each groups as group, index (group.key)}
				{@const open = !collapsed.includes(group.key)}
				{@const groupChecked = groupState(group, index)}
				<li class="bg-background sticky top-0 z-10 flex items-center border-b pl-3">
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
					class="flex items-start gap-3 border-b px-3 py-2 text-sm {openEmailId === email.id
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
				</li>
				{/each}
			{:else}
				<li class="text-muted-foreground p-4 text-center text-sm">
					{$t('app.archived_emails_page.no_emails_found')}
				</li>
			{/each}
		</ul>
	</div>

	<div class="hidden min-h-0 lg:block">
		<ReadingPane emailId={openEmailId} />
	</div>
</div>

{#if archivedEmails.total > archivedEmails.limit}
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
