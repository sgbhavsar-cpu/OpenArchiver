<script lang="ts">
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

	const pages = $derived(Math.max(1, Math.ceil(data.list.total / data.list.pageSize)));

	/** Any change of filter starts again at the first page. */
	function open(change: Record<string, string>) {
		const params = new URLSearchParams({ ...data.filters, page: '', ...change });
		for (const [key, value] of [...params]) if (!value) params.delete(key);
		goto(`/dashboard/attachments?${params}`, { keepFocus: true, noScroll: true });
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
	<h1 class="text-2xl font-bold">{tr('title')}</h1>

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
		<a class="text-sm underline" href="/dashboard/attachments">{tr('clear')}</a>
	</div>

	<p class="text-muted-foreground text-sm">
		{tr('summary', {
			count: data.list.total.toLocaleString(),
			size: formatBytes(data.list.totalBytes, 1),
		})}
		{#if data.filters.from || data.filters.to}
			· {[data.filters.from, data.filters.to].filter(Boolean).join(' – ')}
		{/if}
		· {tr('content_hint')}
		<a class="underline" href="/dashboard/search?searchIn=attachment_content">{tr('content_link')}</a>
	</p>

	{#if data.list.items.length}
		<AttachmentTable files={data.list.items} />
	{:else}
		<p class="text-muted-foreground text-sm">{tr('empty')}</p>
	{/if}

	{#if pages > 1}
		<div class="flex items-center justify-center gap-3 text-sm">
			<Button
				variant="outline"
				disabled={data.list.page <= 1}
				onclick={() => open({ page: String(data.list.page - 1) })}>{tr('previous')}</Button
			>
			{tr('page', { page: data.list.page, pages })}
			<Button
				variant="outline"
				disabled={data.list.page >= pages}
				onclick={() => open({ page: String(data.list.page + 1) })}>{tr('next')}</Button
			>
		</div>
	{/if}
</div>
