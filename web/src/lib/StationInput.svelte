<script lang="ts">
	import { onDestroy } from 'svelte';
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

	let counter = 0;
	const uid = `station-${++counter}-${Math.random().toString(36).slice(2, 7)}`;

	let query = $state(value?.stationName ?? '');
	let items = $state<Station[]>([]);
	let open = $state(false);
	let highlighted = $state(-1);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;
	let syncedId = value?.valStationId ?? '';

	// 親側で value が差し替わったら（入れ替えなど）表示も追従する。
	// 入力中は value が null になるので、null では何もしない。
	$effect(() => {
		const station = value;
		if (station && station.valStationId !== syncedId) {
			syncedId = station.valStationId;
			query = station.stationName;
			items = [];
			open = false;
			highlighted = -1;
		}
	});

	onDestroy(() => {
		clearTimeout(timer);
		controller?.abort();
	});

	async function oninput() {
		value = null;
		highlighted = -1;
		clearTimeout(timer);
		const keyword = query.trim();
		if (!keyword) {
			items = [];
			open = false;
			controller?.abort();
			return;
		}

		timer = setTimeout(async () => {
			controller?.abort();
			controller = new AbortController();
			try {
				const res = await fetch(`/api/suggest?keyword=${encodeURIComponent(keyword)}`, {
					signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
				});
				const data = (await res.json().catch(() => ({}))) as {
					items?: { id: string; name: string; kind?: 'station' | 'busStop' }[];
				};
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				items = (data.items ?? []).map((p) => ({
					valStationId: p.id,
					stationName: p.name,
					kind: p.kind === 'busStop' ? 'busStop' : 'station'
				}));
				open = items.length > 0;
			} catch (err) {
				if (err instanceof DOMException && err.name === 'AbortError') return;
				items = [];
				open = false;
			}
		}, 180);
	}

	function choose(station: Station) {
		syncedId = station.valStationId;
		value = station;
		query = station.stationName;
		items = [];
		open = false;
		highlighted = -1;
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
			? 'w-full border-b-2 border-transparent bg-transparent pb-0.5 text-left text-[22px] font-bold leading-tight tracking-tight text-jre outline-none transition-colors placeholder:font-semibold placeholder:text-muted/40 focus:border-jre/60'
			: 'w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 pr-12 text-[15px] font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-jre/70 focus:ring-2 focus:ring-jre/20'
	);
</script>

<div class="relative block">
	{#if label}
		<label for={uid} class="mb-1 block text-[10px] font-semibold tracking-[0.14em] text-muted"
			>{label}</label
		>
	{/if}
	<input
		id={uid}
		bind:value={query}
		{placeholder}
		oninput={oninput}
		onkeydown={onkeydown}
		onfocus={() => {
			if (items.length) open = true;
		}}
		onblur={() => {
			timer = setTimeout(() => (open = false), 120);
		}}
		autocomplete="off"
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={open}
		aria-controls="{uid}-list"
		aria-activedescendant={open && highlighted >= 0 ? `${uid}-opt-${highlighted}` : undefined}
		class={inputClass}
	/>
	{#if value && variant === 'default'}
		<span class="absolute right-3 top-[calc(50%+2px)] font-mono text-[10px] text-muted/70">
			{value.valStationId}
		</span>
	{/if}

	{#if open}
		<ul
			id="{uid}-list"
			role="listbox"
			class="absolute top-full z-20 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-line bg-surface-2 py-1 shadow-2xl shadow-black/60"
		>
			{#each items as station, i (station.valStationId + station.stationName)}
				<li id="{uid}-opt-{i}" role="option" aria-selected={i === highlighted}>
					<button
						type="button"
						onmousedown={(e) => {
							e.preventDefault();
							choose(station);
						}}
						tabindex="-1"
						class="flex w-full items-baseline justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors {i ===
						highlighted
							? 'bg-jre/15 text-ink'
							: 'text-ink hover:bg-white/5'}"
					>
						<span class="flex min-w-0 items-center gap-1.5">
							{#if station.kind === 'busStop'}
								<span
									class="shrink-0 rounded bg-warn/20 px-1 py-0.5 text-[9px] font-semibold text-warn"
									>バス</span
								>
							{/if}
							<span class="truncate">{station.stationName}</span>
						</span>
						<span class="shrink-0 font-mono text-[10px] text-muted">{station.valStationId}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>
