<script lang="ts">
	import type { PageData } from './$types';
	import { goto, invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Table from '$lib/components/ui/table';
	import { api } from '$lib/api.client';
	import { formatBytes } from '$lib/utils';
	import { t } from '$lib/translations';
	import type { CleanupBatchResult, CleanupRuleField } from '@open-archiver/types';

	let { data }: { data: PageData } = $props();

	const fields: CleanupRuleField[] = ['sender', 'domain', 'subject', 'folder'];
	let field = $state<CleanupRuleField>('sender');
	let value = $state('');
	let sourceId = $derived(data.sourceId);
	let preview = $derived(data.preview);
	let error = $state('');
	let confirming = $state(false);
	let running = $state(false);
	let stopRequested = false;
	let progress = $state({ done: 0, total: 0, failed: 0 });
	let finished = $state(false);

	const tr = (key: string, values: Record<string, unknown> = {}) =>
		$t(`app.cleanup.${key}`, values as never);

	async function request(url: string, options?: RequestInit) {
		const res = await api(url, options);
		if (!res.ok) {
			const body = await res.json().catch(() => ({}));
			throw new Error(body.message ?? res.statusText);
		}
		return res.status === 204 ? null : res.json();
	}

	async function changeRules(action: () => Promise<unknown>) {
		error = '';
		finished = false;
		try {
			await action();
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}

	const addRule = (ruleField: CleanupRuleField, ruleValue: string) =>
		changeRules(() =>
			request('/cleanup/rules', {
				method: 'POST',
				body: JSON.stringify({ field: ruleField, value: ruleValue }),
			})
		);

	async function submitRule(event: SubmitEvent) {
		event.preventDefault();
		await addRule(field, value);
		if (!error) value = '';
	}

	async function run() {
		confirming = false;
		running = true;
		finished = false;
		stopRequested = false;
		error = '';
		progress = { done: 0, total: preview.matched, failed: 0 };
		const skip: string[] = [];
		try {
			let result: CleanupBatchResult;
			do {
				result = await request('/cleanup/run', {
					method: 'POST',
					body: JSON.stringify({ sourceId: sourceId || undefined, skip }),
				});
				skip.push(...result.failed);
				progress.done += result.deleted;
				progress.failed = skip.length;
			} while (result.remaining > 0 && !stopRequested);
			finished = true;
		} catch (e) {
			error = (e as Error).message;
		}
		await invalidateAll();
		running = false;
	}
</script>

<svelte:head>
	<title>{tr('title')} | OpenArchiver</title>
</svelte:head>

<div class="space-y-6">
	<div>
		<h1 class="text-2xl font-bold">{tr('title')}</h1>
		<p class="text-muted-foreground text-sm">{tr('intro')}</p>
	</div>

	{#if !data.deletionEnabled}
		<Alert.Root>
			<Alert.Description>{tr('disabled')}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if error}
		<Alert.Root variant="destructive">
			<Alert.Description>{error}</Alert.Description>
		</Alert.Root>
	{/if}

	<form onsubmit={submitRule} class="flex flex-wrap gap-2">
		<select class="bg-background h-10 rounded-md border px-2 text-sm" bind:value={field}>
			{#each fields as f (f)}
				<option value={f}>{tr(`field_${f}`)}</option>
			{/each}
		</select>
		<Input class="h-10 min-w-64 flex-1" bind:value required minlength={3} />
		<Button type="submit" class="h-10 cursor-pointer" disabled={running}>{tr('add_rule')}</Button>
	</form>

	<section class="space-y-2">
		<h2 class="font-semibold">{tr('rules')}</h2>
		{#if data.rules.length === 0}
			<p class="text-muted-foreground text-sm">{tr('no_rules')}</p>
		{:else}
			<div class="rounded-md border">
				<Table.Root>
					<Table.Body>
						{#each data.rules as rule (rule.id)}
							<Table.Row>
								<Table.Cell class="w-48">{tr(`field_${rule.field}`)}</Table.Cell>
								<Table.Cell class="font-medium">{rule.value}</Table.Cell>
								<Table.Cell class="w-32 text-right">
									{tr('matches')}:
									{preview.perRule.find((r) => r.id === rule.id)?.matched ?? 0}
								</Table.Cell>
								<Table.Cell class="w-28 text-right">
									<Button
										variant="ghost"
										size="sm"
										class="cursor-pointer"
										disabled={running}
										onclick={() =>
											changeRules(() =>
												request(`/cleanup/rules/${rule.id}`, { method: 'DELETE' })
											)}
									>
										{tr('remove')}
									</Button>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</section>

	<section class="flex flex-wrap items-center gap-3 rounded-md border p-4">
		<label class="flex items-center gap-2 text-sm">
			{tr('scope')}
			<select
				class="bg-background h-9 rounded-md border px-2"
				value={sourceId}
				onchange={(e) =>
					goto(`?source=${e.currentTarget.value}`, { keepFocus: true, noScroll: true })}
				disabled={running}
			>
				<option value="">{tr('all_sources')}</option>
				{#each data.sources as source (source.id)}
					<option value={source.id}>{source.name}</option>
				{/each}
			</select>
		</label>
		<span class="flex-1 text-sm font-semibold" aria-live="polite">
			{#if running}
				{tr('progress', { done: progress.done, total: progress.total })}
			{:else}
				{tr('summary', {
					matched: preview.matched,
					total: preview.total,
					size: formatBytes(preview.matchedBytes),
				})}
			{/if}
		</span>
		{#if running}
			<progress class="w-48" value={progress.done} max={progress.total}></progress>
			<Button variant="outline" class="cursor-pointer" onclick={() => (stopRequested = true)}>
				{tr('stop')}
			</Button>
		{:else}
			<Button
				variant="destructive"
				class="cursor-pointer"
				disabled={!data.deletionEnabled || !preview.matched}
				onclick={() => (confirming = true)}
			>
				{tr('delete_button', { count: preview.matched ?? 0 })}
			</Button>
		{/if}
	</section>

	{#if finished}
		<Alert.Root>
			<Alert.Description>
				{tr('done', { done: progress.done })}
				{#if progress.failed}
					{tr('failed', { count: progress.failed })}
				{/if}
			</Alert.Description>
		</Alert.Root>
	{/if}
	{#if preview.onLegalHold}
		<p class="text-sm">{tr('held', { count: preview.onLegalHold })}</p>
	{/if}

	{#if preview.sample.length}
		<section class="space-y-2">
			<h2 class="font-semibold">{tr('sample')}</h2>
			<ul class="max-h-80 divide-y overflow-auto rounded-md border text-sm">
				{#each preview.sample as email (email.id)}
					<li>
						<a
							class="hover:bg-muted flex gap-3 px-3 py-1.5"
							href={`/dashboard/archived-emails/${email.id}`}
							target="_blank"
						>
							<span class="w-64 shrink-0 truncate">{email.sender}</span>
							<span class="flex-1 truncate">{email.subject}</span>
							<span class="text-muted-foreground">
								{new Date(email.sentAt).toLocaleDateString()}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if preview.topSenders.length}
		<section class="space-y-2">
			<h2 class="font-semibold">{tr('top_senders')}</h2>
			<ul class="divide-y rounded-md border text-sm">
				{#each preview.topSenders as top (top.sender)}
					<li class="flex items-center gap-3 px-3 py-1">
						<span class="flex-1 truncate">{top.sender}</span>
						<span class="text-muted-foreground">{top.count}</span>
						<Button
							variant="ghost"
							size="sm"
							class="cursor-pointer"
							disabled={running}
							onclick={() => addRule('sender', top.sender)}
						>
							{tr('add_rule')}
						</Button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>

<Dialog.Root bind:open={confirming}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{tr('confirm_title', { count: preview.matched ?? 0 })}</Dialog.Title>
			<Dialog.Description>{tr('confirm_text')}</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" class="cursor-pointer" onclick={() => (confirming = false)}>
				{tr('cancel')}
			</Button>
			<Button variant="destructive" class="cursor-pointer" onclick={run}>{tr('confirm')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
