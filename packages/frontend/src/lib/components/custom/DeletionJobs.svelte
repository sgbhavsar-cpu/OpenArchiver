<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import {
		deletionJobs,
		isActive,
		refreshDeletionJobs,
		stopOrDismissDeletionJob,
		stopWatchingDeletionJobs,
	} from '$lib/deletionJobs.svelte';
	import { setAlert } from '$lib/components/custom/alert/alert-state.svelte';
	import { authStore } from '$lib/stores/auth.store';
	import { t } from '$lib/translations';

	const tr = (key: string, values: Record<string, unknown> = {}) =>
		$t(`app.deletion_jobs.${key}`, values as never);

	onMount(() => {
		// The token reaches the store after this mounts; asking before then is refused.
		// Read once per token, outside the effect that sets it, so the two cannot loop.
		let seen: string | null = null;
		const unsubscribe = authStore.subscribe(({ accessToken }) => {
			if (!accessToken || accessToken === seen) return;
			seen = accessToken;
			queueMicrotask(() => void refreshDeletionJobs());
		});
		return () => {
			unsubscribe();
			stopWatchingDeletionJobs();
		};
	});

	async function stop(id: string) {
		try {
			await stopOrDismissDeletionJob(id);
		} catch (e) {
			setAlert({
				type: 'error',
				title: tr('stop_error'),
				message: (e as Error).message,
				duration: 5000,
				show: true,
			});
		}
	}
</script>

{#if deletionJobs.list.length}
	<ul class="mb-4 divide-y rounded-md border text-sm" aria-live="polite">
		{#each deletionJobs.list as job (job.id)}
			<li class="flex flex-wrap items-center gap-3 px-3 py-2">
				<span class="min-w-0 flex-1 truncate">
					<span class="font-medium">{tr(`status_${job.status}`)}</span>
					· {job.label}
				</span>
				<span class="text-muted-foreground">
					{tr('progress', {
						deleted: job.deleted.toLocaleString(),
						total: job.total.toLocaleString(),
					})}
					{#if job.failed}
						· {tr('failed', { count: job.failed })}
					{/if}
				</span>
				{#if job.error}
					<span class="text-destructive w-full truncate" title={job.error}>{job.error}</span>
				{/if}
				{#if isActive(job)}
					<progress class="w-40" value={job.deleted + job.failed} max={job.total}></progress>
					<Button variant="outline" size="sm" class="cursor-pointer" onclick={() => stop(job.id)}>
						{tr('stop')}
					</Button>
				{:else}
					<Button variant="ghost" size="sm" class="cursor-pointer" onclick={() => stop(job.id)}>
						{tr('dismiss')}
					</Button>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
