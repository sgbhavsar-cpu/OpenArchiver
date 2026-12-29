<script lang="ts">
	import { t } from '$lib/translations';
	import { formatBytes } from '$lib/utils';
	import Highlight from './Highlight.svelte';
	import Ban from 'lucide-svelte/icons/ban';
	import type { RemovedAttachment } from '@open-archiver/types';

	let { files, terms = [] }: { files: RemovedAttachment[]; terms?: string[] } = $props();
</script>

<ul class="space-y-1 text-xs">
	{#each files as file (file.id)}
		<li class="text-muted-foreground flex items-start gap-2 rounded-md border border-dashed p-2">
			<Ban class="mt-0.5 h-3.5 w-3.5 shrink-0" />
			<span class="min-w-0 break-words">
				<span class="text-foreground font-medium line-through"
					><Highlight text={file.filename} {terms} /></span
				>
				({formatBytes(file.sizeBytes, 1)}):
				{$t('app.attachments.removed_note', {
					by: file.removedBy,
					date: new Date(file.removedAt).toLocaleDateString(),
					reason: file.reason,
				} as never)}
			</span>
		</li>
	{/each}
</ul>
