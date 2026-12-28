<script lang="ts">
	import { splitByTerms } from '$lib/highlight';

	let { text, terms = [] }: { text: string; terms?: string[] } = $props();
</script>

{#each splitByTerms(text, terms) as segment}{#if segment.match}<mark
			class="bg-yellow-300 text-black">{segment.text}</mark
		>{:else}{segment.text}{/if}{/each}
