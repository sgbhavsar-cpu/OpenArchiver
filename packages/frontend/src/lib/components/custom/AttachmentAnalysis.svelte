<script lang="ts">
	import { base } from '$app/paths';
	import BarList from './BarList.svelte';
	import AttachmentTable from './AttachmentTable.svelte';
	import { formatBytes } from '$lib/utils';
	import { t } from '$lib/translations';
	import type { AttachmentAnalytics, SizeCount } from '@open-archiver/types';

	let {
		stats,
		sourceId,
		from,
		to,
	}: { stats: AttachmentAnalytics; sourceId: string; from: string; to: string } = $props();

	const tr = (key: string, values: Record<string, unknown> = {}) =>
		$t(`app.attachments.${key}`, values as never);

	const MB = 1024 * 1024;
	/** The size buckets the server counts, in bytes. */
	const BUCKETS = [0, 100 * 1024, MB, 5 * MB, 10 * MB];

	/** The file list, limited like the figures on this page. */
	function filesUrl(extra: Record<string, string> = {}) {
		const params = new URLSearchParams({ source: sourceId, from, to, ...extra });
		for (const [key, value] of [...params]) if (!value) params.delete(key);
		return `${base}/dashboard/attachments?${params}`;
	}

	const rows = (items: SizeCount[], label: (key: string) => string, href: (key: string) => string) =>
		items.map((item) => ({
			key: item.key,
			label: label(item.key),
			count: item.bytes,
			display: tr('files_and_size', {
				count: item.count.toLocaleString(),
				size: formatBytes(item.bytes, 1),
			}),
			href: href(item.key),
		}));

	const bucketLabel = (key: string) => {
		const i = Number(key);
		if (i === 0) return tr('under', { size: formatBytes(BUCKETS[1]) });
		if (i === BUCKETS.length - 1) return tr('at_least', { size: formatBytes(BUCKETS[i]) });
		return `${formatBytes(BUCKETS[i])} – ${formatBytes(BUCKETS[i + 1])}`;
	};
	const bucketUrl = (key: string) => {
		const i = Number(key);
		return filesUrl({
			minSize: String(Math.round(BUCKETS[i])),
			maxSize: i < BUCKETS.length - 1 ? String(Math.round(BUCKETS[i + 1])) : '',
		});
	};

	const panels = $derived([
		{
			title: tr('by_type'),
			rows: rows(stats.types, (k) => tr(`type_${k}`), (k) => filesUrl({ type: k })),
		},
		{ title: tr('by_size'), rows: rows(stats.sizes, bucketLabel, bucketUrl) },
		{
			title: tr('by_year'),
			rows: rows(stats.years, (k) => k, (k) => filesUrl({ from: `${k}-01-01`, to: `${k}-12-31` })),
		},
		{
			title: tr('by_sender'),
			rows: stats.senders.map((s) => ({
				key: s.sender,
				label: s.name || s.sender,
				sublabel: s.name ? s.sender : undefined,
				count: s.bytes,
				display: tr('files_and_size', {
					count: s.count.toLocaleString(),
					size: formatBytes(s.bytes, 1),
				}),
				href: filesUrl({ q: s.sender }),
			})),
		},
	]);

	const tiles = $derived([
		{
			label: tr('with_attachments'),
			value: stats.emailsWithAttachments.toLocaleString(),
			note: tr('of_emails', {
				percent: stats.emails ? Math.round((100 * stats.emailsWithAttachments) / stats.emails) : 0,
				count: stats.emails.toLocaleString(),
			}),
		},
		{
			label: tr('unique_files'),
			value: stats.files.toLocaleString(),
			note: tr('space_used', { size: formatBytes(stats.bytes, 1) }),
		},
		{
			label: tr('saved'),
			value: formatBytes(Math.max(0, stats.bytesWithoutSharing - stats.bytes), 1),
			note: tr('saved_note'),
		},
		{
			label: tr('repeated'),
			value: formatBytes(stats.repeatedBytes, 1),
			note: tr('repeated_note', { count: stats.repeatedFiles.toLocaleString() }),
		},
		{
			label: tr('largest_file'),
			value: formatBytes(stats.largest[0]?.sizeBytes ?? 0, 1),
			note: stats.largest[0]?.filename ?? '',
		},
	]);
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 class="text-xl font-bold">{tr('title')}</h2>
		<a class="text-sm underline" href={filesUrl()}>{tr('view_all')}</a>
	</div>

	<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
		{#each tiles as tile (tile.label)}
			<div class="min-w-0 rounded-md border p-3">
				<p class="text-muted-foreground text-xs">{tile.label}</p>
				<p class="text-2xl font-semibold">{tile.value}</p>
				<p class="text-muted-foreground truncate text-xs" title={tile.note}>{tile.note}</p>
			</div>
		{/each}
	</div>

	{#if stats.files}
		<div class="grid gap-4 lg:grid-cols-2">
			{#each panels as panel (panel.title)}
				<section class="rounded-md border p-4">
					<h3 class="mb-2 font-semibold">{panel.title}</h3>
					<BarList rows={panel.rows} openLabel={tr('show_files')} />
				</section>
			{/each}
		</div>
		<section class="rounded-md border p-4">
			<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
				<h3 class="font-semibold">{tr('largest_files')}</h3>
				<a class="text-sm underline" href={filesUrl()}>{tr('top_100')}</a>
			</div>
			<AttachmentTable files={stats.largest} />
		</section>
	{/if}
</div>
