<script lang="ts">
	import type { FolderNode } from '$lib/folders';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Folder from 'lucide-svelte/icons/folder';
	import Self from './FolderTree.svelte';

	let {
		nodes,
		selected,
		onSelect,
		depth = 0,
	}: {
		nodes: FolderNode[];
		selected: string | null;
		onSelect: (path: string) => void;
		depth?: number;
	} = $props();

	let collapsed = $state<Record<string, boolean>>({});
</script>

<ul>
	{#each nodes as node (node.path)}
		<li>
			<div
				class="flex items-center rounded-md text-sm {selected === node.path
					? 'bg-accent font-semibold'
					: 'hover:bg-muted'}"
				style="padding-left: {depth * 0.875}rem"
			>
				{#if node.children.length > 0}
					<button
						type="button"
						class="cursor-pointer p-1"
						aria-label={node.name}
						aria-expanded={!collapsed[node.path]}
						onclick={() => (collapsed[node.path] = !collapsed[node.path])}
					>
						{#if collapsed[node.path]}
							<ChevronRight class="h-3.5 w-3.5" />
						{:else}
							<ChevronDown class="h-3.5 w-3.5" />
						{/if}
					</button>
				{:else}
					<span class="w-[1.375rem] shrink-0"></span>
				{/if}
				<button
					type="button"
					class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pr-2 text-left"
					onclick={() => onSelect(node.path)}
				>
					<Folder class="text-muted-foreground h-4 w-4 shrink-0" />
					<span class="flex-1 truncate" title={node.name}>{node.name}</span>
					{#if node.count > 0}
						<span class="text-muted-foreground text-xs">{node.count}</span>
					{/if}
				</button>
			</div>
			{#if node.children.length > 0 && !collapsed[node.path]}
				<Self nodes={node.children} {selected} {onSelect} depth={depth + 1} />
			{/if}
		</li>
	{/each}
</ul>
