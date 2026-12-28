<script lang="ts">
	import { formatDateStore } from '$lib/stores/dateFormat.store';
	import Paperclip from 'lucide-svelte/icons/paperclip';
	import Avatar from './Avatar.svelte';
	import Highlight from './Highlight.svelte';

	let {
		sender,
		subject,
		date,
		snippet = '',
		folder = '',
		attachments = [],
		hasAttachments = false,
		terms = [],
	}: {
		sender: string;
		subject: string | null | undefined;
		date: Date | string | number;
		snippet?: string;
		folder?: string;
		attachments?: string[];
		hasAttachments?: boolean;
		terms?: string[];
	} = $props();
</script>

<span class="flex min-w-0 gap-3">
	<Avatar name={sender} />
	<span class="min-w-0 flex-1">
		<span class="flex items-center justify-between gap-2">
			<span class="truncate font-semibold"><Highlight text={sender} {terms} /></span>
			{#if hasAttachments || attachments.length > 0}
				<Paperclip class="text-muted-foreground h-3.5 w-3.5 shrink-0" />
			{/if}
		</span>
		<span class="flex items-baseline justify-between gap-2">
			<span class="truncate"><Highlight text={subject ?? ''} {terms} /></span>
			<span class="text-muted-foreground shrink-0 text-xs">{$formatDateStore(date)}</span>
		</span>
		{#if snippet || folder}
			<span class="text-muted-foreground flex items-center justify-between gap-2 text-xs">
				<span class="truncate"><Highlight text={snippet} {terms} /></span>
				{#if folder}
					<span class="bg-muted shrink-0 rounded px-1.5 py-0.5">{folder}</span>
				{/if}
			</span>
		{/if}
		{#if attachments.length > 0}
			<span class="mt-1 flex items-center gap-2 text-xs">
				<span class="max-w-48 truncate rounded border px-2 py-1"
					><Highlight text={attachments[0]} {terms} /></span
				>
				{#if attachments.length > 1}
					<span class="text-muted-foreground">+{attachments.length - 1}</span>
				{/if}
			</span>
		{/if}
	</span>
</span>
