<script lang="ts">
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Select from '$lib/components/ui/select';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Switch } from '$lib/components/ui/switch';
	import ChipInput from './ChipInput.svelte';
	import { ChevronDown, X } from 'lucide-svelte';
	import { t } from '$lib/translations';
	import { api } from '$lib/api.client';
	import type { SearchFacetResult } from '@open-archiver/types';

	/** Permission-scoped typeahead suggestions for a facet field (e.g. mailboxes). */
	const loadFacet = (field: string) => async (query: string) => {
		try {
			const res = await api(
				`/search/facets?field=${field}&query=${encodeURIComponent(query)}`
			);
			if (!res.ok) return [];
			const data = (await res.json()) as SearchFacetResult;
			return data.values ?? [];
		} catch {
			return [];
		}
	};
	const loadMailboxSuggestions = loadFacet('mailboxes');

	let {
		availableSources = null,
		selectedSources = $bindable([]),
		excludedSources = $bindable([]),
		from = $bindable(''),
		notFrom = $bindable(''),
		to = $bindable(''),
		notTo = $bindable(''),
		cc = $bindable(''),
		bcc = $bindable(''),
		subject = $bindable(''),
		exact = $bindable([]),
		mailboxes = $bindable([]),
		dateFrom = $bindable(''),
		dateTo = $bindable(''),
		searchIn = $bindable([]),
		hasAttachments = $bindable('any'),
	}: {
		/** null = the user cannot list ingestion sources (no read:ingestion permission). */
		availableSources?: { id: string; name: string }[] | null;
		selectedSources?: string[];
		excludedSources?: string[];
		from?: string;
		notFrom?: string;
		to?: string;
		notTo?: string;
		cc?: string;
		bcc?: string;
		subject?: string;
		/** The text filters that match whole words only. */
		exact?: string[];
		mailboxes?: string[];
		dateFrom?: string;
		dateTo?: string;
		searchIn?: string[];
		hasAttachments?: string;
	} = $props();

	const scopes = [
		'subject',
		'body',
		'attachment_name',
		'attachment_content',
		'from',
		'to',
	] as const;

	const activeCount = $derived(
		[
			selectedSources.length > 0,
			excludedSources.length > 0,
			!!from,
			!!notFrom,
			!!to,
			!!notTo,
			!!cc,
			!!bcc,
			!!subject,
			mailboxes.length > 0,
			!!dateFrom || !!dateTo,
			searchIn.length > 0,
			hasAttachments !== 'any',
		].filter(Boolean).length
	);

	// Date range uses native date inputs (bound to the yyyy-mm-dd string props): typeable
	// for long spans, with a built-in picker, and no parsing/locale plumbing needed.
	const clearDates = () => {
		dateFrom = '';
		dateTo = '';
	};

	const toggleExact = (field: string, on: boolean) => {
		exact = on ? [...exact, field] : exact.filter((f) => f !== field);
	};

	const toggleScope = (scope: string, checked: boolean) => {
		searchIn = checked ? [...searchIn, scope] : searchIn.filter((s) => s !== scope);
	};

	const toggleSource = (list: 'include' | 'exclude', id: string, checked: boolean) => {
		if (list === 'include') {
			selectedSources = checked
				? [...selectedSources, id]
				: selectedSources.filter((s) => s !== id);
			// A source can't be both included and excluded; drop it from the other list.
			if (checked) excludedSources = excludedSources.filter((s) => s !== id);
		} else {
			excludedSources = checked
				? [...excludedSources, id]
				: excludedSources.filter((s) => s !== id);
			if (checked) selectedSources = selectedSources.filter((s) => s !== id);
		}
	};

	const clearAll = () => {
		selectedSources = [];
		excludedSources = [];
		from = notFrom = to = notTo = cc = bcc = subject = '';
		exact = [];
		mailboxes = [];
		dateFrom = '';
		dateTo = '';
		searchIn = [];
		hasAttachments = 'any';
	};

	const sourceDropdownLabel = (ids: string[], fallback: string) =>
		ids.length > 0 ? `${fallback} (${ids.length})` : fallback;

	const attachmentOptions = $derived([
		{ value: 'any', label: $t('app.search.attachments_any') },
		{ value: 'true', label: $t('app.search.attachments_with') },
		{ value: 'false', label: $t('app.search.attachments_without') },
	]);
	const attachmentTrigger = $derived(
		attachmentOptions.find((o) => o.value === hasAttachments)?.label ??
			$t('app.search.attachments_any')
	);
</script>

<div class="space-y-4">
			{#if availableSources && availableSources.length > 0}
				<div class="space-y-1.5">
					<Label>{$t('app.search.sources')}</Label>
					<div class="flex flex-wrap gap-2">
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="outline" size="sm">
										{sourceDropdownLabel(
											selectedSources,
											$t('app.search.include_sources')
										)}
										<ChevronDown class="ml-1 size-4" />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content class="max-h-72 overflow-y-auto">
								{#each availableSources as source (source.id)}
									<DropdownMenu.CheckboxItem
										checked={selectedSources.includes(source.id)}
										onCheckedChange={(checked) =>
											toggleSource('include', source.id, checked === true)}
									>
										{source.name}
									</DropdownMenu.CheckboxItem>
								{/each}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="outline" size="sm">
										{sourceDropdownLabel(
											excludedSources,
											$t('app.search.exclude_sources')
										)}
										<ChevronDown class="ml-1 size-4" />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content class="max-h-72 overflow-y-auto">
								{#each availableSources as source (source.id)}
									<DropdownMenu.CheckboxItem
										checked={excludedSources.includes(source.id)}
										onCheckedChange={(checked) =>
											toggleSource('exclude', source.id, checked === true)}
									>
										{source.name}
									</DropdownMenu.CheckboxItem>
								{/each}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
				</div>
			{/if}

			<div class="space-y-1.5">
				<Label>{$t('app.search.date_range')}</Label>
				<div class="grid grid-cols-2 gap-2">
					<div class="space-y-1">
						<Label for="date-from" class="text-muted-foreground text-xs font-normal">
							{$t('app.search.date_from')}
						</Label>
						<Input
							id="date-from"
							type="date"
							class="cursor-pointer"
							max={dateTo || undefined}
							bind:value={dateFrom}
						/>
					</div>
					<div class="space-y-1">
						<Label for="date-to" class="text-muted-foreground text-xs font-normal">
							{$t('app.search.date_to')}
						</Label>
						<Input
							id="date-to"
							type="date"
							class="cursor-pointer"
							min={dateFrom || undefined}
							bind:value={dateTo}
						/>
					</div>
				</div>
				{#if dateFrom || dateTo}
					<Button variant="ghost" size="sm" class="h-7 px-2" onclick={clearDates}>
						<X class="mr-1 size-3" />
						{$t('app.search.clear_dates')}
					</Button>
				{/if}
			</div>

			{#snippet exactSwitch(field: string)}
				<div class="flex shrink-0 items-center gap-1.5">
					<Switch
						id="exact-{field}"
						checked={exact.includes(field)}
						onCheckedChange={(on) => toggleExact(field, on)}
					/>
					<Label for="exact-{field}" class="cursor-pointer text-xs font-normal">
						{$t('app.search.exact')}
					</Label>
				</div>
			{/snippet}
			{#snippet textFilter(field: string, label: string, value: string, set: (v: string) => void)}
				<div class="space-y-1.5">
					<Label for="filter-{field}">{label}</Label>
					<div class="flex items-center gap-2">
						<Input
							id="filter-{field}"
							autocomplete="off"
							{value}
							oninput={(e) => set(e.currentTarget.value)}
						/>
						{@render exactSwitch(field)}
					</div>
				</div>
			{/snippet}

			<p class="text-muted-foreground text-xs">{$t('app.search.text_filter_hint')}</p>
			{@render textFilter('from', $t('app.search.from_filter'), from, (v) => (from = v))}
			{@render textFilter('to', $t('app.search.to_filter'), to, (v) => (to = v))}
			{@render textFilter('subject', $t('app.search.scope_subject'), subject, (v) => (subject = v))}
			{@render textFilter('cc', $t('app.search.cc_filter'), cc, (v) => (cc = v))}
			{@render textFilter('bcc', $t('app.search.bcc_filter'), bcc, (v) => (bcc = v))}
			{@render textFilter('notFrom', $t('app.search.exclude_from'), notFrom, (v) => (notFrom = v))}
			{@render textFilter('notTo', $t('app.search.exclude_to'), notTo, (v) => (notTo = v))}
			<div class="space-y-1.5">
				<Label for="filter-mailboxes">{$t('app.search.mailboxes')}</Label>
				<ChipInput
					id="filter-mailboxes"
					bind:values={mailboxes}
					placeholder={$t('app.search.add_value_hint')}
					loadSuggestions={loadMailboxSuggestions}
				/>
			</div>
			<div class="space-y-1.5">
				<Label>{$t('app.search.search_in')}</Label>
				<div class="flex flex-wrap gap-x-4 gap-y-2">
					{#each scopes as scope (scope)}
						<div class="flex items-center gap-1.5">
							<Checkbox
								id="scope-{scope}"
								checked={searchIn.includes(scope)}
								onCheckedChange={(checked) => toggleScope(scope, checked === true)}
							/>
							<Label for="scope-{scope}" class="cursor-pointer font-normal">
								{$t(`app.search.scope_${scope}`)}
							</Label>
						</div>
					{/each}
				</div>
			</div>

			<div class="space-y-1.5">
				<Label>{$t('app.search.attachments_filter')}</Label>
				<Select.Root type="single" bind:value={hasAttachments}>
					<Select.Trigger class="w-full cursor-pointer">
						{attachmentTrigger}
					</Select.Trigger>
					<Select.Content>
						{#each attachmentOptions as option (option.value)}
							<Select.Item
								value={option.value}
								label={option.label}
								class="cursor-pointer"
							>
								{option.label}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
	{#if activeCount > 0}
		<Button variant="ghost" size="sm" onclick={clearAll}>
			<X class="mr-1 size-4" />
			{$t('app.search.clear_filters')}
		</Button>
	{/if}
</div>
