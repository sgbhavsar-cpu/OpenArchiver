<script lang="ts">
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import Trash from 'lucide-svelte/icons/trash-2';

	interface Row {
		key: string;
		label: string;
		sublabel?: string;
		count: number;
		/** Shown in place of the count, for bars that measure something else, such as bytes. */
		display?: string;
		href: string;
	}

	let {
		rows,
		selected = null,
		onSelect,
		openLabel,
		onDelete,
		deleteLabel = '',
	}: {
		rows: Row[];
		selected?: string | null;
		/** Omitted when a row has nothing to drill into; clicking it then opens the emails. */
		onSelect?: (key: string) => void;
		openLabel: string;
		onDelete?: (key: string, label: string, count: number) => void;
		deleteLabel?: string;
	} = $props();

	const max = $derived(Math.max(1, ...rows.map((r) => r.count)));
</script>

{#snippet bar(row: Row)}
	<span class="flex justify-between gap-3">
		<span class="truncate" title={row.sublabel ? `${row.label} <${row.sublabel}>` : row.label}>
			{row.label}
			{#if row.sublabel}
				<span class="text-muted-foreground text-xs">{row.sublabel}</span>
			{/if}
		</span>
		<span class="shrink-0 tabular-nums">{row.display ?? row.count.toLocaleString()}</span>
	</span>
	<span class="bg-muted mt-1 block h-1.5 rounded-r">
		<span class="bg-chart-1 block h-full rounded-r" style="width: {(row.count / max) * 100}%"
		></span>
	</span>
{/snippet}

<ul class="max-h-96 overflow-auto">
	{#each rows as row (row.key)}
		<li
			class="flex items-center gap-1 rounded-md pr-1 {selected === row.key
				? 'bg-accent'
				: 'hover:bg-muted'}"
		>
			{#if onSelect}
				<button
					type="button"
					class="min-w-0 flex-1 cursor-pointer px-2 py-1.5 text-left text-sm"
					aria-pressed={selected === row.key}
					onclick={() => onSelect(row.key)}
				>
					{@render bar(row)}
				</button>
			{:else}
				<a class="min-w-0 flex-1 px-2 py-1.5 text-sm" href={row.href}>{@render bar(row)}</a>
			{/if}
			<a
				class="text-muted-foreground hover:text-foreground p-1.5"
				href={row.href}
				title={openLabel}
				aria-label="{openLabel}: {row.label}"
			>
				<ExternalLink class="h-4 w-4" />
			</a>
			{#if onDelete}
				<button
					type="button"
					class="text-muted-foreground hover:text-destructive cursor-pointer p-1.5"
					title={deleteLabel}
					aria-label="{deleteLabel}: {row.label}"
					onclick={() => onDelete(row.key, row.label, row.count)}
				>
					<Trash class="h-4 w-4" />
				</button>
			{/if}
		</li>
	{/each}
</ul>
