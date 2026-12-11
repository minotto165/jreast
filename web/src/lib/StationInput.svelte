<script lang="ts">
	import type { Station } from '#lib/types';

	let {
		label = '',
		placeholder = '駅名を入力',
		variant = 'default',
		value = $bindable<Station | null>(null)
	}: {
		label?: string;
		placeholder?: string;
		variant?: 'default' | 'hero';
		value: Station | null;
	} = $props();

	let query = $state(value?.stationName ?? '');
	let items = $state<Station[]>([]);
	let open = $state(false);
	let highlighted = $state(-1);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;

	async function oninput() {
		value = null;
		highlighted = -1;
		clearTimeout(timer);
		const keyword = query.trim();
		if (!keyword) {
			items = [];
			open = false;
			return;
		}

		timer = setTimeout(async () => {
			controller?.abort();
			controller = new AbortController();
			try {
				const res = await fetch(`/api/suggest?keyword=${encodeURIComponent(keyword)}`, {
					signal: controller.signal
				});
				const data = (await res.json()) as { items?: Station[] };
				items = data.items ?? [];
				open = items.length > 0;
			} catch {
				/* abort */
			}
		}, 180);
	}

	function choose(station: Station) {
		value = station;
		query = station.stationName;
		items = [];
		open = false;
	}

	function onkeydown(event: KeyboardEvent) {
		if (!open) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			highlighted = (highlighted + 1) % items.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			highlighted = (highlighted - 1 + items.length) % items.length;
		} else if (event.key === 'Enter' && highlighted >= 0) {
			event.preventDefault();
			choose(items[highlighted]);
		} else if (event.key === 'Escape') {
			open = false;
		}
	}

	const inputClass = $derived(
		variant === 'hero'
			? 'w-full border-b-2 border-transparent bg-transparent pb-0.5 text-center text-[26px] font-bold leading-tight tracking-tight text-jre outline-none transition-colors placeholder:font-semibold placeholder:text-muted/40 focus:border-jre/60'
			: 'w-full rounded-full border border-line bg-surface-2 py-2.5 pl-4 pr-12 text-[15px] font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-jre/70 focus:ring-2 focus:ring-jre/20'
	);
</script>

<label class="relative block">
	{#if label}
		<span class="mb-1 block text-[10px] font-semibold tracking-[0.14em] text-muted">{label}</span>
	{/if}
	<input
		bind:value={query}
		{placeholder}
		oninput={oninput}
		onkeydown={onkeydown}
		onfocus={() => {
			if (items.length) open = true;
		}}
		onblur={() => setTimeout(() => (open = false), 120)}
		autocomplete="off"
		class={inputClass}
	/>
	{#if value && variant === 'default'}
		<span class="absolute right-3 bottom-2.5 font-mono text-[10px] text-muted/70">
			{value.valStationId}
		</span>
	{/if}

	{#if open}
		<ul
			class="absolute top-full z-20 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-line bg-surface-2 py-1 shadow-2xl shadow-black/60"
		>
			{#each items as station, i (station.valStationId + station.stationName)}
				<li>
					<button
						type="button"
						onmousedown={(e) => {
							e.preventDefault();
							choose(station);
						}}
						class="flex w-full items-baseline justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors {i ===
						highlighted
							? 'bg-jre/15 text-ink'
							: 'text-ink hover:bg-white/5'}"
					>
						<span class="truncate">{station.stationName}</span>
						<span class="shrink-0 font-mono text-[10px] text-muted">{station.valStationId}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</label>
