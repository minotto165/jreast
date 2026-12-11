<script lang="ts">
	import { page } from '$app/state';

	type Item = { href: string; label: string; icon: 'route' | 'train' };

	const items: Item[] = [
		{ href: '/', label: '経路検索', icon: 'route' },
		{ href: '/trainlocation', label: '列車走行位置', icon: 'train' }
	];

	const isActive = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

<nav
	class="fixed inset-x-0 bottom-0 z-30 border-t border-white/5 bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
>
	<div class="mx-auto flex max-w-2xl">
		{#each items as item (item.href)}
			<a
				href={item.href}
				class="flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium tracking-wide transition-colors {isActive(
					item.href
				)
					? 'text-jre'
					: 'text-muted hover:text-ink'}"
			>
				{#if item.icon === 'route'}
					<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M5 20V10M12 20V4M19 20v-7" stroke-linecap="round" />
					</svg>
				{:else}
					<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="1.8">
						<rect x="5" y="4" width="14" height="13" rx="3" />
						<path d="M7.5 8h9M8 13h.01M16 13h.01M8.5 20l-1 1.5M15.5 20l1 1.5" stroke-linecap="round" />
					</svg>
				{/if}
				{item.label}
			</a>
		{/each}
	</div>
</nav>
