<script lang="ts">
	let { name }: { name: string } = $props();

	const COLORS = [
		'bg-teal-200',
		'bg-indigo-200',
		'bg-amber-200',
		'bg-rose-200',
		'bg-sky-200',
		'bg-lime-200',
	];

	const initials = $derived(
		(name.match(/(?<![\p{L}\p{N}])[\p{L}\p{N}]/gu) ?? ['?']).slice(0, 2).join('').toUpperCase()
	);
	const color = $derived(
		COLORS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLORS.length]
	);
</script>

<span
	aria-hidden="true"
	class="{color} flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-slate-800"
	>{initials}</span
>
