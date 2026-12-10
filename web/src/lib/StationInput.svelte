<script lang="ts">
	import type { Station } from '#lib/types';

	let {
		label,
		placeholder = '駅名',
		value = $bindable<Station | null>(null)
	}: {
		label: string;
		placeholder?: string;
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
</script>

<label class="relative flex flex-col gap-1 text-xs text-neutral-500">
	{label}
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
		class="w-full rounded border border-neutral-300 bg-transparent px-3 py-2 text-base text-neutral-900 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:text-neutral-100 dark:focus:border-neutral-300"
	/>
	{#if value}
		<span class="absolute right-2 bottom-2.5 font-mono text-[10px] text-neutral-400">
			{value.valStationId}
		</span>
	{/if}

	{#if open}
		<ul
			class="absolute top-full z-10 mt-1 max-h-64 w-full overflow-auto rounded border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
		>
			{#each items as station, i (station.valStationId + station.stationName)}
				<li>
					<button
						type="button"
						onmousedown={(e) => {
							e.preventDefault();
							choose(station);
						}}
						class="flex w-full items-baseline justify-between gap-3 px-3 py-1.5 text-left text-sm {i ===
						highlighted
							? 'bg-neutral-100 dark:bg-neutral-800'
							: 'hover:bg-neutral-100 dark:hover:bg-neutral-800'}"
					>
						<span class="truncate text-neutral-900 dark:text-neutral-100">{station.stationName}</span>
						<span class="shrink-0 font-mono text-[10px] text-neutral-400">{station.valStationId}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</label>
