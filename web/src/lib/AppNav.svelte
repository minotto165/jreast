<script lang="ts">
	import { page } from '$app/state';

	const items = [
		{ href: '/', label: '経路検索', icon: 'route' },
		{ href: '/trainlocation', label: '列車走行位置', icon: 'train' }
	];

	const isActive = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

<nav
	class="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.06] bg-[#0c0e10]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
>
	<div class="mx-auto flex max-w-2xl">
		{#each items as item (item.href)}
			<a
				href={item.href}
				aria-current={isActive(item.href) ? 'page' : undefined}
				class="relative flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[10px] font-medium tracking-wide transition-colors {isActive(
					item.href
				)
					? 'text-jre'
					: 'text-muted'}"
			>
				{#if isActive(item.href)}
					<span class="absolute inset-x-6 top-0 h-0.5 rounded-full bg-jre"></span>
				{/if}
				{#if item.icon === 'route'}
					<svg viewBox="0 0 24 24" class="size-[22px]" fill="currentColor" aria-hidden="true">
						<rect x="4" y="8" width="3.2" height="12" rx="1.6" />
						<rect x="10.4" y="4" width="3.2" height="16" rx="1.6" />
						<rect x="16.8" y="10" width="3.2" height="10" rx="1.6" />
					</svg>
				{:else}
					<svg viewBox="0 0 24 24" class="size-[22px]" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
						<rect x="5" y="3.5" width="14" height="13.5" rx="3" />
						<path d="M7.5 7.5h9M8.2 12.5h.01M15.8 12.5h.01M8 17l-1.2 2.5M16 17l1.2 2.5" stroke-linecap="round" />
					</svg>
				{/if}
				{item.label}
			</a>
		{/each}
	</div>
</nav>
