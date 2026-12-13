<script lang="ts">
	import StationInput from '#lib/StationInput.svelte';
	import { lineIconSrc } from '#lib/lineicon';
	import type { Station, TrainLocationLine, TrainLocationView } from '#lib/types';

	let station = $state<Station | null>({ valStationId: '22828', stationName: '東京' });
	let lines = $state<TrainLocationLine[]>([]);
	let linesLoading = $state(false);
	let linesError = $state<string | null>(null);
	let loadedStation = $state<string | null>(null);

	let mode = $state<'lines' | 'diagram'>('lines');
	let selectedLine = $state<TrainLocationLine | null>(null);
	let view = $state<TrainLocationView | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);

	let abort: AbortController | undefined;
	let token = 0;

	function fmtUpdated(raw: string | null) {
		if (!raw) return null;
		const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
		return m ? `${m[1]}/${m[2]}/${m[3]} ${m[4]}:${m[5]}` : raw;
	}

	function trainsAt(tileId: string) {
		return view?.trains.filter((t) => t.tileId === tileId) ?? [];
	}

	const firstTrainTile = $derived.by(() => {
		if (!view) return Infinity;
		const index = view.tiles.findIndex((tile) =>
			view!.trains.some((t) => t.tileId === tile.tileId)
		);
		return index < 0 ? Infinity : index;
	});

	async function loadLines() {
		if (!station) {
			linesError = '駅を選んでください';
			return;
		}
		linesLoading = true;
		linesError = null;
		lines = [];
		loadedStation = null;
		const my = ++token;
		try {
			const res = await fetch(
				`/api/trainlocation/lines?stationId=${encodeURIComponent(station.valStationId)}`,
				{ signal: AbortSignal.timeout(20_000) }
			);
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			if (my !== token) return;
			lines = data.lines ?? [];
			loadedStation = station.stationName;
		} catch (err) {
			if (my === token) linesError = String(err);
		} finally {
			if (my === token) linesLoading = false;
		}
	}

	async function fetchTrain(line: TrainLocationLine) {
		abort?.abort();
		abort = new AbortController();
		const my = ++token;
		loading = true;
		error = null;
		try {
			const res = await fetch(
				`/api/trainlocation/train?screenCode=${encodeURIComponent(line.screenCode)}`,
				{
					signal: AbortSignal.any([abort.signal, AbortSignal.timeout(25_000)])
				}
			);
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			if (my !== token) return;
			view = data as TrainLocationView;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			if (my !== token) return;
			error = err instanceof Error ? err.message : String(err);
		} finally {
			if (my === token) loading = false;
		}
	}

	async function openLine(line: TrainLocationLine) {
		// openType 1 だけがアプリ内データを持つ
		if (line.openType !== 1) return;
		selectedLine = line;
		view = null;
		error = null;
		mode = 'diagram';
		await fetchTrain(line);
	}

	function closeDiagram() {
		abort?.abort();
		mode = 'lines';
		selectedLine = null;
		view = null;
		error = null;
	}

	function reload() {
		if (selectedLine) fetchTrain(selectedLine);
		else loadLines();
	}
</script>

<svelte:head>
	<title>列車走行位置 · jreast</title>
</svelte:head>

{#if mode === 'lines'}
	<main class="mx-auto max-w-2xl px-4 pt-2">
		<header class="relative flex items-center justify-center py-2">
			<a
				href="/"
				aria-label="乗り換え案内へ"
				class="absolute left-0 rounded-full p-1.5 text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M15 5l-7 7 7 7" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</a>
			<h1 class="text-[15px] font-semibold tracking-wide">列車走行位置</h1>
		</header>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				loadLines();
			}}
			class="mt-2 flex items-end gap-2"
		>
			<div class="min-w-0 flex-1">
				<StationInput label="駅" placeholder="駅名を入力" bind:value={station} />
			</div>
			<button
				type="submit"
				disabled={linesLoading}
				aria-label="路線を取得"
				class="grid size-11 shrink-0 place-items-center rounded-xl bg-jre text-white transition active:scale-95 disabled:opacity-50"
			>
				{#if linesLoading}
					<svg viewBox="0 0 24 24" class="size-4.5 animate-spin" fill="none" stroke="currentColor" stroke-width="2.2">
						<path d="M12 3a9 9 0 1 0 9 9" stroke-linecap="round" />
					</svg>
				{:else}
					<svg viewBox="0 0 24 24" class="size-4.5" fill="none" stroke="currentColor" stroke-width="2.4">
						<path d="m5 12 5 5L19 7" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				{/if}
			</button>
		</form>

		{#if linesError}
			<p class="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-[12px] text-danger">{linesError}</p>
		{/if}

		{#if !linesLoading && !linesError && loadedStation && !lines.length}
			<p class="mt-6 rounded-xl bg-surface px-4 py-4 text-center text-[12px] text-muted">
				{loadedStation} で走行位置に対応する路線が見つかりませんでした。
			</p>
		{/if}

		{#if lines.length}
			<div class="mt-4 flex items-baseline justify-between px-1">
				<h2 class="text-[11px] font-semibold text-muted">{loadedStation} の路線</h2>
				<span class="text-[10px] text-muted/70">{lines.length}</span>
			</div>
			<div class="mt-2 flex flex-col gap-2 pb-4">
				{#each lines as line (line.screenCode)}
					<a
						href={line.openType === 1 ? '#' : (line.siteUrl ?? '#')}
						target={line.openType === 1 ? undefined : '_blank'}
						rel="noopener noreferrer"
						onclick={(e) => {
							if (line.openType === 1) {
								e.preventDefault();
								openLine(line);
							}
						}}
						class="flex items-center gap-3 rounded-xl bg-surface px-3 py-3 text-left transition active:scale-[0.99]"
					>
						<img
							src={lineIconSrc(line.iconName)}
							alt=""
							class="size-8 shrink-0 rounded-[6px]"
						/>
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[14px] font-bold leading-tight">{line.lineName}</span>
							{#if line.section}
								<span class="mt-0.5 block truncate text-[10px] text-muted">{line.section}</span>
							{/if}
						</span>
						{#if line.openType !== 1}
							<span class="rounded border border-line px-1 py-px text-[9px] text-muted">外部</span>
						{/if}
						<svg viewBox="0 0 24 24" class="size-4 shrink-0 text-muted/60" fill="none" stroke="currentColor" stroke-width="2">
							<path d="M9 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
					</a>
				{/each}
			</div>
		{/if}
	</main>
{:else}
	<main class="mx-auto max-w-2xl px-4 pb-6 pt-2">
		<header class="relative flex items-center justify-center py-2">
			<span class="absolute left-0 text-[10px] font-bold tracking-tighter text-muted/60">◀RT</span>
			<h1 class="text-[15px] font-semibold tracking-wide">列車走行位置</h1>
			<button
				type="button"
				onclick={closeDiagram}
				aria-label="路線一覧に戻る"
				class="absolute right-0 rounded-full p-1.5 text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
					<path d="m6 6 12 12M18 6 6 18" stroke-linecap="round" />
				</svg>
			</button>
		</header>

		{#if loading}
			<div class="mt-6 flex flex-col gap-4 px-2">
				{#each [0, 1, 2, 3, 4, 5] as i (i)}
					<div class="h-6 animate-pulse rounded-full bg-surface" style="animation-delay:{i * 90}ms"></div>
				{/each}
			</div>
		{:else if error}
			<p class="mt-6 break-all rounded-xl bg-surface px-4 py-4 text-[12px] text-danger">{error}</p>
		{:else if view}
			<div class="mt-2 flex items-center gap-2 px-1">
				<span class="size-2 rounded-full" style="background:{view.lineColor}"></span>
				<span class="text-[12px] font-semibold">{view.lineName}</span>
				<span class="ml-auto text-[10px] text-muted">
					{#if view.dateTime}更新 {fmtUpdated(view.dateTime)} · {/if}{view.trains.length} 本
				</span>
			</div>

			{#if view.direction.header}
				<p class="mt-2 px-1 text-[10px] text-muted">{view.direction.header} 方面</p>
			{/if}

			<div class="relative mx-auto mt-2 w-full max-w-md">
				<span
					class="pointer-events-none absolute bottom-5 left-[27px] top-4 w-2.5 rounded-full"
					style="background:{view.lineColor}"
				></span>

				{#each view.tiles as tile, ti (tile.tileId)}
					{@const trains = trainsAt(tile.tileId)}
					{#if tile.kind === 'station'}
						<div class="relative grid grid-cols-[56px_1fr] items-center">
							<span class="flex justify-center">
								<span
									class="z-10 size-3.5 rounded-full border-[3px] bg-bg"
									style="border-color:{view.lineColor}"
								></span>
							</span>
							<span
								class="py-3 text-[15px] font-semibold {ti < firstTrainTile ? 'text-muted/60' : 'text-ink'}"
							>
								{tile.stationName}
							</span>
						</div>

						{#each trains as t (`${tile.tileId}-${t.side}-${t.trainNo}`)}
							<div class="relative grid grid-cols-[56px_1fr] items-center">
								<span class="flex justify-center py-1">
									<span class="relative grid place-items-center">
										<span
											class="absolute size-11 rounded-full"
											style="background:color-mix(in oklab, {view.lineColor} 26%, transparent)"
										></span>
										<span
											class="relative grid size-7 place-items-center rounded-md bg-white shadow-lg"
											style="color:{view.lineColor}"
										>
											<svg viewBox="0 0 24 24" class="size-4.5" fill="none" stroke="currentColor" stroke-width="2">
												<rect x="5" y="4" width="14" height="13" rx="3" />
												<path d="M8 8h8M8.5 13h.01M15.5 13h.01" stroke-linecap="round" />
											</svg>
										</span>
									</span>
								</span>
								<span class="flex flex-wrap items-baseline gap-x-1.5 py-1 text-[10px]">
									<span class="font-semibold text-ink">{t.type}</span>
									<span class="text-muted">{t.destination}行</span>
									{#if t.delay > 0}
										<span class="font-semibold text-warn">遅延 {t.delay}分</span>
									{/if}
								</span>
							</div>
						{/each}
					{:else}
						{#each trains as t (`${tile.tileId}-${t.side}-${t.trainNo}`)}
							<div class="relative grid grid-cols-[56px_1fr] items-center">
								<span class="flex justify-center py-1">
									<span class="relative grid place-items-center">
										<span
											class="absolute size-11 rounded-full"
											style="background:color-mix(in oklab, {view.lineColor} 20%, transparent)"
										></span>
										<span
											class="relative grid size-7 place-items-center rounded-full text-white"
											style="background:{view.lineColor}"
										>
											<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2">
												<rect x="5" y="4" width="14" height="13" rx="3" />
												<path d="M8 8h8M8.5 13h.01M15.5 13h.01" stroke-linecap="round" />
											</svg>
										</span>
									</span>
								</span>
								<span class="flex flex-wrap items-baseline gap-x-1.5 py-1 text-[10px]">
									<span class="font-semibold text-ink">{t.type}</span>
									<span class="text-muted">{t.destination}行</span>
									{#if t.delay > 0}
										<span class="font-semibold text-warn">遅延 {t.delay}分</span>
									{/if}
								</span>
							</div>
						{/each}
					{/if}
				{/each}
			</div>

			{#if view.unplaced > 0}
				<p class="mt-2 px-1 text-[10px] text-muted">
					位置を特定できない列車が {view.unplaced} 本あります。
				</p>
			{/if}

			{#if view.direction.footer}
				<p class="mt-2 px-1 text-[10px] text-muted">{view.direction.footer} 方面</p>
			{/if}
		{/if}
	</main>

	<button
		type="button"
		onclick={reload}
		disabled={loading}
		aria-label="更新"
		class="fixed bottom-24 right-5 z-20 grid size-14 place-items-center rounded-full bg-jre text-white shadow-xl shadow-black/40 transition active:scale-95 disabled:opacity-60"
	>
		<svg viewBox="0 0 24 24" class="size-6" fill="none" stroke="currentColor" stroke-width="2.2">
			<path d="M20 11a8 8 0 1 0-2.3 5.7" stroke-linecap="round" />
			<path d="M20 4v7h-7" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	</button>
{/if}
