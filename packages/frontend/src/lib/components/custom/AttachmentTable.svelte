<script lang="ts">
	import { base } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import { api } from '$lib/api.client';
	import { setAlert } from '$lib/components/custom/alert/alert-state.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { formatBytes } from '$lib/utils';
	import { t } from '$lib/translations';
	import Download from 'lucide-svelte/icons/download';
	import Mail from 'lucide-svelte/icons/mail';
	import Trash from 'lucide-svelte/icons/trash-2';
	import type { AttachmentCopies, AttachmentFile } from '@open-archiver/types';

	let { files }: { files: AttachmentFile[] } = $props();

	const tr = (key: string, values: Record<string, unknown> = {}) =>
		$t(`app.attachments.${key}`, values as never);

	let pending = $state<AttachmentFile | null>(null);
	let removing = $state(false);

	const REASONS = ['installer', 'not_business', 'too_large', 'duplicate', 'sensitive', 'other'];
	let reason = $state('');
	let otherReason = $state('');
	let allSources = $state(false);
	let copies = $state<AttachmentCopies | null>(null);

	/** The note users will read: the chosen reason, or the typed one. */
	const note = $derived(
		reason === 'other' ? otherReason.trim() : reason ? tr(`reason_${reason}`) : ''
	);
	const elsewhere = $derived(copies !== null && pending !== null && copies.emails > pending.emails);
	const affected = $derived(allSources && copies ? copies.emails : (pending?.emails ?? 0));

	async function ask(file: AttachmentFile) {
		pending = file;
		reason = otherReason = '';
		allSources = false;
		copies = null;
		const res = await api(`/attachments/${file.id}/copies`);
		// Without permission to remove there is nothing to offer; the removal itself says why.
		if (res.ok && pending?.id === file.id) copies = await res.json();
	}

	const showError = (title: string, message: string) =>
		setAlert({ type: 'error', title, message, duration: 5000, show: true });

	async function download(file: AttachmentFile) {
		try {
			const res = await api(`/storage/download?path=${encodeURIComponent(file.storagePath)}`);
			if (!res.ok) throw new Error(await res.text());
			const url = URL.createObjectURL(await res.blob());
			const a = document.createElement('a');
			a.href = url;
			a.download = file.filename;
			a.click();
			URL.revokeObjectURL(url);
		} catch (e) {
			showError(tr('download_error'), e instanceof Error ? e.message : String(e));
		}
	}

	async function remove() {
		if (!pending) return;
		removing = true;
		try {
			const res = await api(`/attachments/${pending.id}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reason: note, allSources }),
			});
			if (!res.ok) throw new Error((await res.json()).message);
			pending = null;
			await invalidateAll();
		} catch (e) {
			showError(tr('remove_error'), e instanceof Error ? e.message : String(e));
		}
		removing = false;
	}

	const action = 'text-muted-foreground hover:text-foreground inline-block cursor-pointer p-1.5 align-middle';
</script>

<div class="overflow-x-auto">
	<table class="w-full text-sm">
		<thead class="text-muted-foreground border-b text-left">
			<tr>
				<th class="p-2 font-medium">{tr('file')}</th>
				<th class="p-2 text-right font-medium">{tr('size')}</th>
				<th class="p-2 text-right font-medium">{tr('emails')}</th>
				<th class="p-2 font-medium">{tr('latest')}</th>
				<th class="p-2"><span class="sr-only">{tr('actions')}</span></th>
			</tr>
		</thead>
		<tbody>
			{#each files as file (file.id)}
				<tr class="hover:bg-muted border-b">
					<td class="max-w-80 p-2">
						<button
							type="button"
							class="block max-w-full cursor-pointer truncate text-left font-medium hover:underline"
							title={file.filename}
							onclick={() => download(file)}>{file.filename}</button
						>
						<span class="text-muted-foreground text-xs">
							{tr(`type_${file.type}`)} · {file.sourceName}
						</span>
					</td>
					<td class="whitespace-nowrap p-2 text-right tabular-nums">
						{formatBytes(file.sizeBytes, 1)}
					</td>
					<td class="p-2 text-right tabular-nums">{file.emails.toLocaleString()}</td>
					<td class="max-w-96 p-2">
						<a
							class="block truncate hover:underline"
							href="{base}/dashboard/archived-emails/{file.emailId}"
							title={file.subject}>{file.subject || tr('no_subject')}</a
						>
						<span class="text-muted-foreground block truncate text-xs">
							{file.sender} · {new Date(file.sentAt).toLocaleDateString()}
						</span>
					</td>
					<td class="whitespace-nowrap p-2 text-right">
						<button
							type="button"
							class={action}
							title={tr('download')}
							aria-label="{tr('download')}: {file.filename}"
							onclick={() => download(file)}><Download class="h-4 w-4" /></button
						>
						<a
							class={action}
							href="{base}/dashboard/archived-emails/{file.emailId}"
							title={tr('open_email')}
							aria-label="{tr('open_email')}: {file.filename}"><Mail class="h-4 w-4" /></a
						>
						<button
							type="button"
							class="{action} hover:text-destructive"
							title={tr('remove')}
							aria-label="{tr('remove')}: {file.filename}"
							onclick={() => ask(file)}><Trash class="h-4 w-4" /></button
						>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<Dialog.Root
	open={pending !== null}
	onOpenChange={(open) => {
		if (!open && !removing) pending = null;
	}}
>
	<Dialog.Content class="sm:max-w-lg">
		{#if pending}
			<Dialog.Header>
				<Dialog.Title>{tr('remove_title')}</Dialog.Title>
				<Dialog.Description class="break-all">
					{tr('remove_description', {
						name: pending.filename,
						size: formatBytes(pending.sizeBytes, 1),
						count: affected.toLocaleString(),
					})}
				</Dialog.Description>
			</Dialog.Header>
			<div class="space-y-3 text-sm">
				<label class="block space-y-1">
					<span class="font-medium">{tr('reason')}</span>
					<select class="bg-background h-9 w-full rounded-md border px-2" bind:value={reason}>
						<option value="" disabled>{tr('choose_reason')}</option>
						{#each REASONS as option (option)}
							<option value={option}>{tr(`reason_${option}`)}</option>
						{/each}
					</select>
				</label>
				{#if reason === 'other'}
					<input
						class="bg-background h-9 w-full rounded-md border px-2"
						maxlength="200"
						aria-label={tr('other_reason')}
						placeholder={tr('other_reason')}
						bind:value={otherReason}
					/>
				{/if}
				{#if elsewhere && copies}
					<label class="flex cursor-pointer items-start gap-2">
						<input type="checkbox" class="mt-1" bind:checked={allSources} />
						<span>
							{tr('all_copies', { count: copies.emails.toLocaleString() })}
							<span class="text-muted-foreground block text-xs">
								{copies.sources.map((s) => `${s.name}: ${s.emails}`).join(' · ')}
							</span>
						</span>
					</label>
				{/if}
			</div>
			<Dialog.Footer class="sm:justify-start">
				<Button variant="destructive" disabled={removing || !note} onclick={remove}>
					{removing ? tr('removing') : tr('remove_yes')}
				</Button>
				<Button variant="secondary" disabled={removing} onclick={() => (pending = null)}>
					{tr('remove_no')}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
