<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import AppNav from '#lib/AppNav.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>jreast</title>
</svelte:head>

<div class="min-h-dvh bg-bg pb-20 text-ink">
	{@render children()}
</div>
<AppNav />
