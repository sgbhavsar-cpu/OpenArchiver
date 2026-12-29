<script lang="ts">
	import type { PageData } from './$types';
	import { goto, invalidateAll } from '$app/navigation';
	import * as Dialog from '$lib/components/ui/dialog';
	import { api } from '$lib/api.client';
	import { deleteEmails } from '$lib/deleteEmails';
	import { setAlert } from '$lib/components/custom/alert/alert-state.svelte';
	import { Button } from '$lib/components/ui/button';
	import BarList from '$lib/components/custom/BarList.svelte';
	import AttachmentAnalysis from '$lib/components/custom/AttachmentAnalysis.svelte';
	import X from 'lucide-svelte/icons/x';
	import { t } from '$lib/translations';

	let { data }: { data: PageData } = $props();

	const tr = (key: string, values: Record<string, unknown> = {}) =>
		$t(`app.analysis.${key}`, values as never);

	let unit = $state<'month' | 'year'>('month');
	let hovered = $state<{ label: string; count: number } | null>(null);

	type Selection = {
		domain: string | null;
		recipientDomain: string | null;
		from: string;
		to: string;
	};
	const current = $derived<Selection>({
		domain: data.domain,
		recipientDomain: data.recipientDomain,
		from: data.from,
		to: data.to,
	});

	function pageUrl(selection: Selection) {
		const params = new URLSearchParams({ source: data.sourceId });
		if (selection.domain !== null) params.set('domain', selection.domain);
		if (selection.recipientDomain !== null)
			params.set('recipientDomain', selection.recipientDomain);
		if (selection.from) params.set('from', selection.from);
		if (selection.to) params.set('to', selection.to);
		return `/dashboard/analysis?${params}`;
	}
	const select = (change: Partial<Selection>) =>
		goto(pageUrl({ ...current, ...change }), { keepFocus: true, noScroll: true });

	/** The email list showing exactly what a count stands for. */
	function emailsUrl(extra: Partial<Selection> & { sender?: string; recipient?: string }) {
		const params = new URLSearchParams({ ingestionSourceId: data.sourceId, folder: '*' });
		const all = { ...current, ...extra };
		if (all.sender !== undefined) params.set('sender', all.sender);
		else if (all.domain !== null && all.domain !== undefined) params.set('domain', all.domain);
		if (all.recipient !== undefined) params.set('recipient', all.recipient);
		else if (all.recipientDomain !== null)
			params.set('recipientDomain', all.recipientDomain);
		if (all.from) params.set('from', all.from);
		if (all.to) params.set('to', all.to);
		return `/dashboard/archived-emails?${params}`;
	}

	const monthName = (year: number, month: number) =>
		new Date(year, month - 1, 1).toLocaleDateString(undefined, {
			month: 'short',
			year: 'numeric',
		});

	/** One bar per month or year, empty periods included so that time reads evenly. */
	const bars = $derived.by(() => {
		const months = data.analytics?.months ?? [];
		if (!months.length) return [];
		const counts = new Map(months.map((m) => [m.month, m.count]));
		const [firstYear, firstMonth] = months[0].month.split('-').map(Number);
		const [lastYear, lastMonth] = months[months.length - 1].month.split('-').map(Number);
		const result: { label: string; from: string; to: string; count: number }[] = [];
		const pad = (n: number) => String(n).padStart(2, '0');

		if (unit === 'year') {
			for (let year = firstYear; year <= lastYear; year++) {
				const count = months
					.filter((m) => m.month.startsWith(`${year}-`))
					.reduce((sum, m) => sum + m.count, 0);
				result.push({ label: String(year), from: `${year}-01-01`, to: `${year}-12-31`, count });
			}
			return result;
		}

		// A single wrongly dated email (1970) must not produce hundreds of empty bars.
		const span = (lastYear - firstYear) * 12 + lastMonth - firstMonth + 1;
		const keys =
			span <= 240
				? Array.from({ length: span }, (_, i) => {
						const index = firstMonth - 1 + i;
						return `${firstYear + Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
					})
				: months.map((m) => m.month);
		for (const key of keys) {
			const [year, month] = key.split('-').map(Number);
			const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
			result.push({
				label: monthName(year, month),
				from: `${key}-01`,
				to: `${key}-${pad(lastDay)}`,
				count: counts.get(key) ?? 0,
			});
		}
		return result;
	});
	const barMax = $derived(Math.max(1, ...bars.map((b) => b.count)));
	const isSelected = (bar: { from: string; to: string }) =>
		data.from === bar.from && data.to === bar.to;

	const periodLabel = $derived(
		bars.find(isSelected)?.label ?? [data.from, data.to].filter(Boolean).join(' – ')
	);

	const domainRows = $derived(
		(data.analytics?.domains ?? []).map((d) => ({
			key: d.domain,
			label: d.domain || tr('no_sender'),
			count: d.count,
			href: emailsUrl({ domain: d.domain }),
		}))
	);
	const senderRows = $derived(
		(data.analytics?.senders ?? []).map((s) => ({
			key: s.sender,
			label: s.name || s.sender || tr('no_sender'),
			sublabel: s.name && s.name.toLowerCase() !== s.sender ? s.sender : undefined,
			count: s.count,
			href: emailsUrl({ sender: s.sender }),
		}))
	);

	const recipientDomainRows = $derived(
		(data.analytics?.recipientDomains ?? []).map((d) => ({
			key: d.domain,
			label: d.domain || tr('no_recipient'),
			count: d.count,
			href: emailsUrl({ recipientDomain: d.domain }),
		}))
	);
	const recipientRows = $derived(
		(data.analytics?.recipients ?? []).map((r) => ({
			key: r.recipient,
			label: r.name || r.recipient || tr('no_recipient'),
			sublabel: r.name && r.name.toLowerCase() !== r.recipient ? r.recipient : undefined,
			count: r.count,
			href: emailsUrl({ recipient: r.recipient }),
		}))
	);

	/** The row being deleted: its emails are looked up first, so the dialog states the true number. */
	let pending = $state<{ label: string; ids: string[] } | null>(null);
	let deleting = $state(false);
	let deletedCount = $state(0);
	let stopRequested = false;

	const showError = (message: string) =>
		setAlert({
			type: 'error',
			title: tr('delete_error'),
			message,
			duration: 5000,
			show: true,
		});

	async function askDelete(filter: Record<string, string>, label: string) {
		// The same limits as the counts on screen.
		const query = new URLSearchParams(filter);
		if (data.from) query.set('from', data.from);
		if (data.to) query.set('to', data.to);
		if (data.recipientDomain !== null) query.set('recipientDomain', data.recipientDomain);
		try {
			const res = await api(
				`/archived-emails/ingestion-source/${data.sourceId}/selection?${query}`
			);
			const body = await res.json();
			if (!res.ok) throw new Error(body.message);
			deletedCount = 0;
			pending = { label, ids: body.map((row: { id: string }) => row.id) };
		} catch (e) {
			showError(e instanceof Error ? e.message : String(e));
		}
	}

	async function confirmDelete() {
		if (!pending) return;
		deleting = true;
		stopRequested = false;
		const { failed, message } = await deleteEmails(
			pending.ids,
			(deleted) => (deletedCount = deleted),
			() => stopRequested
		);
		deleting = false;
		pending = null;
		if (failed) showError(`${failed}: ${message}`);
		await invalidateAll();
	}

	const closeDialog = () => {
		if (deleting) stopRequested = true;
		else pending = null;
	};

	const chip =
		'flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-sm hover:bg-muted';
</script>

<svelte:head>
	<title>{tr('title')} | OpenArchiver</title>
</svelte:head>

<div class="space-y-4">
	<div class="flex flex-wrap items-center gap-3">
		<h1 class="text-2xl font-bold">{tr('title')}</h1>
		<select
			class="bg-background h-9 rounded-md border px-2 text-sm"
			aria-label={tr('source')}
			value={data.sourceId}
			onchange={(e) => goto(`/dashboard/analysis?source=${e.currentTarget.value}`)}
		>
			{#each data.sources as source (source.id)}
				<option value={source.id}>{source.name}</option>
			{/each}
		</select>
		<div class="flex flex-1 flex-wrap items-center gap-2">
			{#if data.from || data.to}
				<button type="button" class={chip} onclick={() => select({ from: '', to: '' })}>
					{periodLabel}
					<X class="h-3.5 w-3.5" aria-label={tr('clear')} />
				</button>
			{/if}
			{#if data.domain !== null}
				<button type="button" class={chip} onclick={() => select({ domain: null })}>
					{data.domain || tr('no_sender')}
					<X class="h-3.5 w-3.5" aria-label={tr('clear')} />
				</button>
			{/if}
			{#if data.recipientDomain !== null}
				<button type="button" class={chip} onclick={() => select({ recipientDomain: null })}>
					{tr('to_chip', { domain: data.recipientDomain || tr('no_recipient') })}
					<X class="h-3.5 w-3.5" aria-label={tr('clear')} />
				</button>
			{/if}
		</div>
		{#if data.analytics}
			<Button href={emailsUrl({})}>
				{tr('view', { count: data.analytics.total.toLocaleString() })}
			</Button>
		{/if}
	</div>

	{#if !data.analytics || bars.length === 0}
		<p class="text-muted-foreground text-sm">{tr('empty')}</p>
	{:else}
		<section class="rounded-md border p-4">
			<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
				<h2 class="font-semibold">{tr('timeline')}</h2>
				<span class="text-muted-foreground text-sm" aria-live="polite">
					{hovered ? `${hovered.label}: ${hovered.count.toLocaleString()}` : tr('timeline_hint')}
				</span>
				<select
					class="bg-background rounded-md border px-2 py-1 text-sm"
					aria-label={tr('unit')}
					bind:value={unit}
				>
					<option value="month">{tr('by_month')}</option>
					<option value="year">{tr('by_year')}</option>
				</select>
			</div>
			<div class="overflow-x-auto">
				<div class="flex min-w-full items-end gap-0.5">
					{#each bars as bar (bar.from)}
						<button
							type="button"
							class="group flex max-w-24 min-w-9 flex-1 cursor-pointer flex-col items-center rounded-md {isSelected(
								bar
							)
								? 'bg-accent'
								: 'hover:bg-muted'}"
							aria-label="{bar.label}: {bar.count}"
							aria-pressed={isSelected(bar)}
							onmouseenter={() => (hovered = bar)}
							onmouseleave={() => (hovered = null)}
							onfocus={() => (hovered = bar)}
							onblur={() => (hovered = null)}
							onclick={() =>
								select(
									isSelected(bar) ? { from: '', to: '' } : { from: bar.from, to: bar.to }
								)}
						>
							<span class="flex h-40 w-full flex-col items-center justify-end">
								{#if bar.count === barMax || isSelected(bar)}
									<span class="text-xs tabular-nums">{bar.count}</span>
								{/if}
								<span
									class="bg-chart-1 w-3/5 rounded-t {data.from && !isSelected(bar)
										? 'opacity-40'
										: ''}"
									style="height: {bar.count ? Math.max(2, (bar.count / barMax) * 130) : 0}px"
								></span>
							</span>
							<span class="text-muted-foreground border-t py-1 text-[10px] leading-tight">
								{bar.label}
							</span>
						</button>
					{/each}
				</div>
			</div>
		</section>

		<div class="grid gap-4 lg:grid-cols-2">
			<section class="rounded-md border p-4">
				<h2 class="font-semibold">{tr('domains')}</h2>
				<p class="text-muted-foreground mb-2 text-xs">
					{tr('domains_hint', {
						shown: domainRows.length,
						count: data.analytics.domainCount,
					})}
				</p>
				<BarList
					rows={domainRows}
					selected={data.domain}
					openLabel={tr('open')}
					onSelect={(domain) => select({ domain: data.domain === domain ? null : domain })}
					deleteLabel={tr('delete_all')}
					onDelete={(domain, label) => askDelete({ domain }, label)}
				/>
			</section>
			<section class="rounded-md border p-4">
				<h2 class="font-semibold">{tr('senders')}</h2>
				<p class="text-muted-foreground mb-2 text-xs">
					{tr('senders_hint', {
						shown: senderRows.length,
						count: data.analytics.senderCount,
					})}
				</p>
				<BarList
					rows={senderRows}
					openLabel={tr('open')}
					deleteLabel={tr('delete_all')}
					onDelete={(sender, label) => askDelete({ sender }, label)}
				/>
			</section>
			<section class="rounded-md border p-4">
				<h2 class="font-semibold">{tr('recipient_domains')}</h2>
				<p class="text-muted-foreground mb-2 text-xs">
					{tr('recipient_domains_hint', {
						shown: recipientDomainRows.length,
						count: data.analytics.recipientDomainCount,
					})}
				</p>
				<BarList
					rows={recipientDomainRows}
					selected={data.recipientDomain}
					openLabel={tr('open')}
					onSelect={(domain) =>
						select({ recipientDomain: data.recipientDomain === domain ? null : domain })}
				/>
			</section>
			<section class="rounded-md border p-4">
				<h2 class="font-semibold">{tr('recipients')}</h2>
				<p class="text-muted-foreground mb-2 text-xs">
					{tr('recipients_hint', {
						shown: recipientRows.length,
						count: data.analytics.recipientCount,
					})}
				</p>
				<BarList rows={recipientRows} openLabel={tr('open')} />
			</section>
		</div>

		{#if data.attachmentStats}
			<AttachmentAnalysis
				stats={data.attachmentStats}
				sourceId={data.sourceId}
				from={data.from}
				to={data.to}
			/>
		{/if}
	{/if}
</div>

<Dialog.Root
	open={pending !== null}
	onOpenChange={(open) => {
		if (!open) closeDialog();
	}}
>
	<Dialog.Content class="sm:max-w-lg">
		{#if pending}
			<Dialog.Header>
				<Dialog.Title>
					{tr('delete_title', { count: pending.ids.length.toLocaleString() })}
				</Dialog.Title>
				<Dialog.Description class="break-words">
					{tr('delete_description', { name: pending.label })}
					{#if data.from || data.to}
						{tr('delete_period', { period: periodLabel })}
					{/if}
					{#if data.recipientDomain !== null}
						{tr('delete_recipient_domain', {
							domain: data.recipientDomain || tr('no_recipient'),
						})}
					{/if}
				</Dialog.Description>
			</Dialog.Header>
			<Dialog.Footer class="sm:justify-start">
				<Button variant="destructive" disabled={deleting} onclick={confirmDelete}>
					{deleting
						? tr('deleting', { done: deletedCount, total: pending.ids.length })
						: tr('delete_yes')}
				</Button>
				<Button variant="secondary" onclick={closeDialog}>
					{deleting ? tr('stop') : tr('delete_no')}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
