<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { deleteEmails } from '$lib/deleteEmails';
	import { setAlert } from '$lib/components/custom/alert/alert-state.svelte';
	import { t } from '$lib/translations';

	/** The confirmation for deleting one email from a list; `ask` opens it. */
	let { onDeleted }: { onDeleted: (id: string) => void } = $props();

	let target = $state<{ id: string; subject: string } | null>(null);
	let deleting = $state(false);

	export function ask(id: string, subject: string | null | undefined) {
		target = { id, subject: subject || $t('app.archive.no_subject') };
	}

	async function confirm() {
		if (!target) return;
		const { id } = target;
		deleting = true;
		const { failed, message } = await deleteEmails(
			[id],
			() => {},
			() => false
		);
		deleting = false;
		target = null;
		if (failed) {
			setAlert({
				type: 'error',
				title: $t('app.archived_emails_page.delete_error_title'),
				message,
				duration: 5000,
				show: true,
			});
		} else {
			onDeleted(id);
		}
	}
</script>

<Dialog.Root
	open={target !== null}
	onOpenChange={(open) => {
		if (!open && !deleting) target = null;
	}}
>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{$t('app.archived_emails_page.delete_one_title')}</Dialog.Title>
			<Dialog.Description class="break-words">
				{target?.subject}
				<br />
				{$t('app.archived_emails_page.delete_one_description')}
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer class="sm:justify-start">
			<Button variant="destructive" disabled={deleting} onclick={confirm}>
				{deleting
					? $t('app.archived_emails_page.deleting')
					: $t('app.archived_emails_page.delete_one_yes')}
			</Button>
			<Button variant="secondary" disabled={deleting} onclick={() => (target = null)}>
				{$t('app.archived_emails_page.delete_one_no')}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
