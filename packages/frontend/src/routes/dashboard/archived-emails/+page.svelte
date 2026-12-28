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
	import type { PaginatedArchivedEmails } from '@open-archiver/types';
	import { formatDateTimeStore } from '$lib/stores/dateFormat.store';
	import FolderTree from '$lib/components/custom/FolderTree.svelte';
	import ReadingPane from '$lib/components/custom/ReadingPane.svelte';
	import { buildFolderTree } from '$lib/folders';
	import Paperclip from 'lucide-svelte/icons/paperclip';

	let { data }: { data: PageData } = $props();

	let ingestionSources = $derived(data.ingestionSources);
	let archivedEmails = $state<PaginatedArchivedEmails>(data.archivedEmails);
	let selectedIngestionSourceId = $derived(data.selectedIngestionSourceId);

	let selectedIds = $state<string[]>([]);
	let openEmailId = $state<string | null>(null);

	const folderTree = $derived(buildFolderTree(data.folders));
	const selectedFolder = $derived(data.selectedFolder);
	const totalInSource = $derived(data.folders.reduce((sum, f) => sum + f.count, 0));

	/** List URL for the current source and folder. */
	const listUrl = (folder: string | null, page = 1) => {
		const params = new URLSearchParams({
			ingestionSourceId: selectedIngestionSourceId ?? '',
			folder: folder ?? '*',
			page: String(page),
			limit: String(archivedEmails.limit),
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

	const confirmBulkDelete = async () => {
		isBulkDeleting = true;
		const deletedIds: string[] = [];
		try {
			for (const id of selectedIds) {
				const res = await api(`/archived-emails/${id}`, { method: 'DELETE' });
				if (!res.ok) {
					const errorBody = await res.json();
					selectedIds = selectedIds.filter((i) => !deletedIds.includes(i));
					isBulkDeleteDialogOpen = false;
					setAlert({
						type: 'error',
						title: $t('app.archived_emails_page.delete_error_title'),
						message: errorBody.message || JSON.stringify(errorBody),
						duration: 5000,
						show: true,
					});
					return;
				}
				deletedIds.push(id);
			}
			selectedIds = [];
			openEmailId = null;
			isBulkDeleteDialogOpen = false;
			await goto(
				listUrl(selectedFolder),
				{ invalidateAll: true }
			);
		} finally {
			isBulkDeleting = false;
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
		<div class="flex items-center gap-3 border-b px-3 py-2">
			<Checkbox
				onCheckedChange={(checked) => {
					if (checked) {
						selectedIds = [
							...selectedIds,
							...allEmailIds.filter((id) => !selectedIds.includes(id)),
						];
					} else {
						selectedIds = selectedIds.filter((id) => !allEmailIds.includes(id));
					}
				}}
				checked={allCurrentPageSelected
					? true
					: ((someCurrentPageSelected ? 'indeterminate' : false) as any)}
			/>
			<span class="text-muted-foreground text-xs">{archivedEmails.total}</span>
		</div>
		<ul class="min-h-0 flex-1 overflow-auto">
			{#each archivedEmails.items as email (email.id)}
				<li
					class="flex items-start gap-3 border-b px-3 py-2 text-sm {openEmailId === email.id
						? 'bg-accent'
						: 'hover:bg-muted'}"
				>
					<Checkbox
						class="mt-0.5"
						checked={selectedIds.includes(email.id)}
						onCheckedChange={() => {
							if (selectedIds.includes(email.id)) {
								selectedIds = selectedIds.filter((id) => id !== email.id);
							} else {
								selectedIds = [...selectedIds, email.id];
							}
						}}
					/>
					<a
						class="block min-w-0 flex-1"
						href={`/dashboard/archived-emails/${email.id}`}
						aria-current={openEmailId === email.id}
						onclick={(event) => openInPane(event, email.id)}
					>
						<span class="flex items-center justify-between gap-2">
							<span class="truncate font-semibold"
								>{email.senderName || email.senderEmail}</span
							>
							{#if email.hasAttachments}
								<Paperclip class="text-muted-foreground h-3.5 w-3.5 shrink-0" />
							{/if}
						</span>
						<span class="block truncate">{email.subject}</span>
						<span class="text-muted-foreground block text-xs"
							>{$formatDateTimeStore(email.sentAt)}</span
						>
					</a>
				</li>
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
<Dialog.Root bind:open={isBulkDeleteDialogOpen}>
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
					{$t('app.archived_emails_page.deleting')}...
				{:else}
					{$t('app.archived_emails_page.confirm')}
				{/if}
			</Button>
			<Dialog.Close>
				<Button type="button" variant="secondary">
					{$t('app.archived_emails_page.cancel')}
				</Button>
			</Dialog.Close>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
