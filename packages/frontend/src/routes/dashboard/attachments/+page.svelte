<script lang="ts">
	import { base } from '$app/paths';
	import type { PageData } from './$types';
	import { goto } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import AttachmentTable from '$lib/components/custom/AttachmentTable.svelte';
	import type { AttachmentSort, AttachmentType } from '@open-archiver/types';
	import { formatBytes } from '$lib/utils';
	import { t } from '$lib/translations';

	let { data }: { data: PageData } = $props();

	const tr = (key: string, values: Record<string, unknown> = {}) =>
		$t(`app.attachments.${key}`, values as never);

	const SORTS: AttachmentSort[] = ['size', 'emails', 'newest', 'name'];
	const TYPES: AttachmentType[] = [
		'pdf', 'image', 'spreadsheet', 'document', 'presentation',
		'archive', 'email', 'media', 'text', 'other',
	];
	const MB = 1024 * 1024;
	const SIZES = [1, 5, 10, 25].map((n) => n * MB);

	const paged = $derived((data.list ?? data.removed)!);
	const pages = $derived(Math.max(1, Math.ceil(paged.total / paged.pageSize)));

	/** Any change of filter starts again at the first page. */
	function open(change: Record<string, string>) {
		const params = new URLSearchParams({ ...data.filters, page: '', ...change });
		if (data.removed && !('view' in change)) params.set('view', 'removed');
		for (const [key, value] of [...params]) if (!value) params.delete(key);
		goto(`${base}/dashboard/attachments?${params}`, { keepFocus: true, noScroll: true });
	}

	function search(e: SubmitEvent) {
		e.preventDefault();
		const form = new FormData(e.currentTarget as HTMLFormElement);
		open({ q: String(form.get('q') ?? '').trim() });
	}

	const select = 'bg-background h-9 rounded-md border px-2 text-sm';
</script>

<svelte:head>
	<title>{tr('title')} | OpenArchiver</title>
</svelte:head>

<div class="space-y-3">
	<div class="flex flex-wrap items-center gap-3">
		<h1 class="text-2xl font-bold">{tr('title')}</h1>
		<div class="flex gap-1">
			<Button
				variant={data.removed ? 'outline' : 'default'}
				size="sm"
				class="cursor-pointer"
				onclick={() => open({ view: '' })}>{tr('view_stored')}</Button
			>
			<Button
				variant={data.removed ? 'default' : 'outline'}
				size="sm"
				class="cursor-pointer"
				onclick={() => open({ view: 'removed' })}>{tr('view_removed')}</Button
			>
		</div>
	</div>

	<div class="flex flex-wrap items-center gap-2">
		<select
			class={select}
			aria-label={tr('source')}
			value={data.filters.source ?? ''}
			onchange={(e) => open({ source: e.currentTarget.value })}
		>
			<option value="">{tr('all_sources')}</option>
			{#each data.sources as source (source.id)}
				<option value={source.id}>{source.name}</option>
			{/each}
		</select>
		<form class="flex min-w-64 flex-1 gap-2" onsubmit={search}>
			<Input name="q" type="search" class="h-9" placeholder={tr('search_hint')} value={data.filters.q ?? ''} />
			<Button type="submit" class="h-9 cursor-pointer">{tr('search')}</Button>
		</form>
		{#if !data.removed}
		<select
			class={select}
			aria-label={tr('type')}
			value={data.filters.type ?? ''}
			onchange={(e) => open({ type: e.currentTarget.value })}
		>
			<option value="">{tr('all_types')}</option>
			{#each TYPES as type (type)}
				<option value={type}>{tr(`type_${type}`)}</option>
			{/each}
		</select>
		<select
			class={select}
			aria-label={tr('size')}
			value={data.filters.minSize ?? ''}
			onchange={(e) => open({ minSize: e.currentTarget.value, maxSize: '' })}
		>
			<option value="">{tr('any_size')}</option>
			{#each SIZES as size (size)}
				<option value={String(size)}>{tr('at_least', { size: formatBytes(size) })}</option>
			{/each}
		</select>
		<select
			class={select}
			aria-label={tr('sort')}
			value={data.filters.sort ?? 'size'}
			onchange={(e) => open({ sort: e.currentTarget.value })}
		>
			{#each SORTS as sort (sort)}
				<option value={sort}>{tr(`sort_${sort}`)}</option>
			{/each}
		</select>
		<label class="flex cursor-pointer items-center gap-1.5 text-sm">
			<input
				type="checkbox"
				checked={data.filters.hideSmallImages === 'true'}
				onchange={(e) => open({ hideSmallImages: e.currentTarget.checked ? 'true' : '' })}
			/>
			{tr('hide_small_images')}
		</label>
		{/if}
		<a
			class="text-sm underline"
			href="{base}/dashboard/attachments{data.removed ? '?view=removed' : ''}">{tr('clear')}</a
		>
	</div>

	{#if data.removed}
		<p class="text-muted-foreground text-sm">
			{tr('removed_summary', { count: data.removed.total.toLocaleString() })}
		</p>
		{#if data.removed.items.length}
			<div class="overflow-x-auto">
				<table class="w-full text-sm">
					<thead class="text-muted-foreground border-b text-left">
						<tr>
							<th class="p-2 font-medium">{tr('file')}</th>
							<th class="p-2 text-right font-medium">{tr('size')}</th>
							<th class="p-2 font-medium">{tr('reason')}</th>
							<th class="p-2 font-medium">{tr('removed_on')}</th>
							<th class="p-2 font-medium">{tr('email')}</th>
						</tr>
					</thead>
					<tbody>
						{#each data.removed.items as file (file.id)}
							<tr class="hover:bg-muted border-b">
								<td class="max-w-80 p-2">
									<span class="block truncate font-medium" title={file.filename}
										>{file.filename}</span
									>
									<span class="text-muted-foreground text-xs">{file.sourceName}</span>
								</td>
								<td class="whitespace-nowrap p-2 text-right tabular-nums">
									{formatBytes(file.sizeBytes, 1)}
								</td>
								<td class="max-w-64 break-words p-2">{file.reason}</td>
								<td class="p-2">
									{new Date(file.removedAt).toLocaleDateString()}
									<span class="text-muted-foreground block text-xs">{file.removedBy}</span>
								</td>
								<td class="max-w-80 p-2">
									<a
										class="block truncate hover:underline"
										href="{base}/dashboard/archived-emails/{file.emailId}"
										title={file.subject}>{file.subject || tr('no_subject')}</a
									>
									<span class="text-muted-foreground block truncate text-xs">
										{file.sender} · {new Date(file.sentAt).toLocaleDateString()}
									</span>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="text-muted-foreground text-sm">{tr('removed_empty')}</p>
		{/if}
	{:else}
	<p class="text-muted-foreground text-sm">
		{tr('summary', {
			count: data.list!.total.toLocaleString(),
			size: formatBytes(data.list!.totalBytes, 1),
		})}
		{#if data.filters.from || data.filters.to}
			· {[data.filters.from, data.filters.to].filter(Boolean).join(' – ')}
		{/if}
		· {tr('content_hint')}
		<a class="underline" href="{base}/dashboard/search?searchIn=attachment_content">{tr('content_link')}</a>
	</p>

	{#if data.list!.items.length}
		<AttachmentTable files={data.list!.items} />
	{:else}
		<p class="text-muted-foreground text-sm">{tr('empty')}</p>
	{/if}
	{/if}

	{#if pages > 1}
		<div class="flex items-center justify-center gap-3 text-sm">
			<Button
				variant="outline"
				disabled={paged.page <= 1}
				onclick={() => open({ page: String(paged.page - 1) })}>{tr('previous')}</Button
			>
			{tr('page', { page: paged.page, pages })}
			<Button
				variant="outline"
				disabled={paged.page >= pages}
				onclick={() => open({ page: String(paged.page + 1) })}>{tr('next')}</Button
			>
		</div>
	{/if}
</div>
