<script lang="ts">
	import { api } from '$lib/api.client';
	import { t } from '$lib/translations';
	import { formatBytes } from '$lib/utils';
	import { formatDateTimeStore } from '$lib/stores/dateFormat.store';
	import { Button } from '$lib/components/ui/button';
	import Paperclip from 'lucide-svelte/icons/paperclip';
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import EmailPreview from './EmailPreview.svelte';
	import Highlight from './Highlight.svelte';
	import type { ArchivedEmail } from '@open-archiver/types';

	let { emailId, terms = [] }: { emailId: string | null; terms?: string[] } = $props();

	let email = $state<ArchivedEmail | null>(null);
	let loading = $state(false);
	let errorMessage = $state('');

	$effect(() => {
		const id = emailId;
		email = null;
		errorMessage = '';
		if (!id) return;

		const controller = new AbortController();
		loading = true;
		(async () => {
			try {
				const response = await api(`/archived-emails/${id}`, { signal: controller.signal });
				const body = await response.json();
				if (controller.signal.aborted) return;
				if (response.ok) email = body;
				else errorMessage = body.message || $t('app.reading_pane.load_error');
			} catch {
				if (!controller.signal.aborted) errorMessage = $t('app.reading_pane.load_error');
			} finally {
				if (!controller.signal.aborted) loading = false;
			}
		})();
		return () => controller.abort();
	});

	const fullPageUrl = $derived(
		`/dashboard/archived-emails/${emailId}` +
			(terms.length
				? `?q=${encodeURIComponent(terms.map((term) => `"${term}"`).join(' '))}`
				: '')
	);

	async function download(path: string, filename: string) {
		const response = await api(`/storage/download?path=${encodeURIComponent(path)}`);
		if (!response.ok) {
			errorMessage = $t('app.reading_pane.download_error');
			return;
		}
		const url = URL.createObjectURL(await response.blob());
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		URL.revokeObjectURL(url);
	}
</script>

<div class="flex h-full min-h-0 flex-col rounded-md border">
	{#if errorMessage}
		<p class="text-destructive p-3 text-sm" role="alert">{errorMessage}</p>
	{/if}
	{#if !emailId}
		<p class="text-muted-foreground m-auto p-6 text-sm">{$t('app.reading_pane.empty')}</p>
	{:else if loading}
		<p class="text-muted-foreground m-auto p-6 text-sm">
			{$t('app.components.email_preview.loading')}
		</p>
	{:else if email}
		<div class="space-y-1 border-b p-3 text-sm">
			<div class="flex items-start justify-between gap-2">
				<h2 class="text-base font-semibold break-words">
					<Highlight text={email.subject || $t('app.archive.no_subject')} {terms} />
				</h2>
				<a href={fullPageUrl} title={$t('app.reading_pane.open_full')}>
					<Button variant="outline" size="sm">
						<ExternalLink class="h-4 w-4" />
						<span class="sr-only">{$t('app.reading_pane.open_full')}</span>
					</Button>
				</a>
			</div>
			<p class="break-words">
				<span class="text-muted-foreground">{$t('app.archive.from')}:</span>
				<Highlight
					text={email.senderName
						? `${email.senderName} <${email.senderEmail}>`
						: email.senderEmail}
					{terms}
				/>
			</p>
			<p class="max-h-12 overflow-y-auto break-words">
				<span class="text-muted-foreground">{$t('app.archive.to')}:</span>
				<Highlight
					text={email.recipients.map((r) => r.email || r.name).join(', ')}
					{terms}
				/>
			</p>
			<p class="text-muted-foreground">{$formatDateTimeStore(email.sentAt)}</p>
			{#if email.attachments && email.attachments.length > 0}
				<ul class="flex max-h-20 flex-wrap gap-2 overflow-y-auto pt-1">
					{#each email.attachments as attachment (attachment.id)}
						<li>
							<Button
								variant="outline"
								size="sm"
								class="text-xs"
								onclick={() =>
									download(attachment.storagePath, attachment.filename)}
							>
								<Paperclip class="h-3.5 w-3.5" />
								<Highlight text={attachment.filename} {terms} />
								({formatBytes(attachment.sizeBytes)})
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		<div class="min-h-0 flex-1">
			{#key email.id}
				<EmailPreview raw={email.raw} {terms} fill />
			{/key}
		</div>
	{/if}
</div>
