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
	import Avatar from './Avatar.svelte';
	import PostalMime, { type Address } from 'postal-mime';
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

	// The API returns recipients as one list; To and Cc are told apart from the message itself.
	let to = $state('');
	let cc = $state('');

	const formatAddresses = (list: Address[] | undefined) =>
		(list ?? []).map((a) => a.name || a.address).join('; ');

	$effect(() => {
		const current = email;
		to = current?.recipients.map((r) => r.name || r.email).join('; ') ?? '';
		cc = '';
		const raw = current?.raw as unknown as { data?: number[] } | undefined;
		if (!raw?.data) return;
		new PostalMime().parse(new Uint8Array(raw.data)).then((parsed) => {
			if (email !== current || !parsed.to) return;
			to = formatAddresses(parsed.to);
			cc = formatAddresses(parsed.cc);
		});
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
		<div class="space-y-2 border-b p-4 text-sm">
			<div class="flex items-start justify-between gap-2">
				<h2 class="text-xl break-words">
					<Highlight text={email.subject || $t('app.archive.no_subject')} {terms} />
				</h2>
				<a href={fullPageUrl} title={$t('app.reading_pane.open_full')}>
					<Button variant="outline" size="sm">
						<ExternalLink class="h-4 w-4" />
						<span class="sr-only">{$t('app.reading_pane.open_full')}</span>
					</Button>
				</a>
			</div>
			<div class="flex items-start gap-3">
				<Avatar name={email.senderName || email.senderEmail} />
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap justify-between gap-x-3">
						<span class="font-semibold break-words" title={email.senderEmail}>
							<Highlight text={email.senderName || email.senderEmail} {terms} />
						</span>
						<span class="text-muted-foreground text-xs"
							>{$formatDateTimeStore(email.sentAt)}</span
						>
					</div>
					<p class="max-h-12 overflow-y-auto break-words">
						<span class="text-muted-foreground">{$t('app.archive.to')}:</span>
						<Highlight text={to} {terms} />
					</p>
					{#if cc}
						<p class="max-h-12 overflow-y-auto break-words">
							<span class="text-muted-foreground">{$t('app.reading_pane.cc')}:</span>
							<Highlight text={cc} {terms} />
						</p>
					{/if}
				</div>
			</div>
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
								<span><Highlight text={attachment.filename} {terms} /></span>
								({formatBytes(attachment.sizeBytes)})
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		<div class="min-h-0 flex-1">
			<!-- Re-rendered when the terms change, so highlighting can be switched off. -->
			{#key `${email.id}|${terms.join('|')}`}
				<EmailPreview raw={email.raw} {terms} fill />
			{/key}
		</div>
	{/if}
</div>
