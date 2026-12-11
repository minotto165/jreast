<script lang="ts">
	import StationInput from '#lib/StationInput.svelte';
	import type { Station, TrainLocationLine, TrainLocationView } from '#lib/types';

	let station = $state<Station | null>({ valStationId: '22828', stationName: '東京' });
	let lines = $state<TrainLocationLine[]>([]);
	let linesLoading = $state(false);
	let linesError = $state<string | null>(null);
	let loadedStation = $state<string | null>(null);

	let selected = $state<string | null>(null);
	let view = $state<TrainLocationView | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);

	function fmtUpdated(raw: string | null) {
		if (!raw) return null;
		// "2026-06-29T16:10:46,000+09:00" — JS の Date では扱いにくいので先頭だけ使う
		const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
		return m ? `${m[1]}/${m[2]}/${m[3]} ${m[4]}:${m[5]}` : raw;
	}

	function trainsAt(tileId: string) {
		return view?.trains.filter((t) => t.tileId === tileId) ?? [];
	}

	async function loadLines() {
		if (!station) {
			linesError = '駅を選んでください';
			return;
		}
		linesLoading = true;
		linesError = null;
		lines = [];
		selected = null;
		view = null;
		error = null;
		try {
			const res = await fetch(
				`/api/trainlocation/lines?stationId=${encodeURIComponent(station.valStationId)}`
			);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			lines = data.lines ?? [];
			loadedStation = station.stationName;
		} catch (err) {
			linesError = String(err);
		} finally {
			linesLoading = false;
		}
	}

	async function selectLine(line: TrainLocationLine) {
		if (selected === line.screenCode) {
			selected = null;
			view = null;
			return;
		}
		selected = line.screenCode;
		view = null;
		error = null;
		loading = true;
		try {
			const res = await fetch(
				`/api/trainlocation/train?screenCode=${encodeURIComponent(line.screenCode)}`
			);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			view = data as TrainLocationView;
		} catch (err) {
			error = line.siteUrl
				? `この路線の走行位置はアプリ外のサイトで提供されています（${line.siteUrl}）`
				: String(err);
		} finally {
			loading = false;
		}
	}

	function reload() {
		const line = lines.find((l) => l.screenCode === selected);
		if (line) selectLineRefresh(line);
		else loadLines();
	}

	// 選択済み路線の再取得（selectLine のトグルを避ける）
	async function selectLineRefresh(line: TrainLocationLine) {
		loading = true;
		try {
			const res = await fetch(
				`/api/trainlocation/train?screenCode=${encodeURIComponent(line.screenCode)}`
			);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			view = data as TrainLocationView;
			error = null;
		} catch (err) {
			error = String(err);
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>列車走行位置 · jreast</title>
</svelte:head>

<main class="mx-auto max-w-2xl px-4 pt-4">
	<header class="relative flex items-center justify-center py-1">
		<a
			href="/"
			aria-label="閉じる"
			class="absolute left-0 grid size-9 place-items-center rounded-full text-muted transition hover:bg-white/5 hover:text-ink"
		>
			<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
				<path d="m6 6 12 12M18 6 6 18" stroke-linecap="round" />
			</svg>
		</a>
		<h1 class="text-[15px] font-semibold tracking-wide">列車走行位置</h1>
	</header>

	<form
		onsubmit={(e) => {
			e.preventDefault();
			loadLines();
		}}
		class="mt-3 rounded-3xl bg-surface p-4"
	>
		<div class="flex items-end gap-2.5">
			<div class="min-w-0 flex-1">
				<StationInput label="駅" bind:value={station} />
			</div>
			<button
				type="submit"
				disabled={linesLoading}
				class="grid size-12 shrink-0 place-items-center rounded-2xl bg-jre text-white shadow-lg shadow-jre/20 transition active:scale-95 disabled:opacity-50"
				aria-label="路線を取得"
			>
				{#if linesLoading}
					<svg viewBox="0 0 24 24" class="size-5 animate-spin" fill="none" stroke="currentColor" stroke-width="2.2">
						<path d="M12 3a9 9 0 1 0 9 9" stroke-linecap="round" />
					</svg>
				{:else}
					<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.4">
						<path d="m5 12 5 5L19 7" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				{/if}
			</button>
		</div>
		{#if linesError}
			<p class="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-[12px] text-danger">{linesError}</p>
		{/if}
	</form>

	{#if lines.length}
		<section class="mt-5">
			<div class="mb-2 flex items-baseline justify-between px-1">
				<h2 class="text-[12px] font-semibold text-muted">{loadedStation} の路線</h2>
				<span class="text-[10px] text-muted/70">{lines.length}</span>
			</div>
			<div class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
				{#each lines as line (line.screenCode)}
					{@const active = selected === line.screenCode}
					<button
						type="button"
						onclick={() => selectLine(line)}
						class="flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[12px] font-medium transition active:scale-[0.98] {active
							? 'text-ink'
							: 'border-line text-muted hover:text-ink'}"
						style={active
							? `border-color:${line.lineColor ? `#${line.lineColor}` : '#33a06b'};background:color-mix(in oklab, ${line.lineColor ? `#${line.lineColor}` : '#33a06b'} 22%, transparent)`
							: ''}
					>
						<span
							class="size-2 shrink-0 rounded-full"
							style="background:{line.lineColor ? `#${line.lineColor}` : '#8d99a3'}"
						></span>
						{line.lineName}
						{#if line.section}
							<span class="text-[10px] opacity-60">{line.section}</span>
						{/if}
						{#if line.openType !== '1'}
							<span class="rounded border border-current px-1 text-[9px] opacity-50">外部</span>
						{/if}
					</button>
				{/each}
			</div>
		</section>
	{/if}

	{#if loading}
		<div class="mt-6 flex flex-col gap-2.5">
			{#each [0, 1, 2, 3, 4] as i (i)}
				<div class="h-9 animate-pulse rounded-xl bg-surface" style="animation-delay:{i * 90}ms"></div>
			{/each}
		</div>
	{:else if error}
		<p class="mt-6 break-all rounded-2xl bg-surface px-4 py-4 text-[12px] text-danger">{error}</p>
	{:else if view}
		<section class="mt-5">
			<div class="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1">
				<h2 class="text-[15px] font-bold">{view.lineName}</h2>
				<span class="ml-auto text-[10px] text-muted">
					{#if view.dateTime}更新 {fmtUpdated(view.dateTime)} · {/if}{view.trains.length} 本
				</span>
			</div>
			{#if view.direction.header}
				<p class="mt-0.5 px-1 text-[10px] text-muted/70">{view.direction.header} 方面</p>
			{/if}

			<div class="relative mt-3">
				<span
					class="pointer-events-none absolute bottom-6 left-[16px] top-6 w-2 rounded-full opacity-90"
					style="background:{view.lineColor}"
				></span>

				{#each view.tiles as tile (tile.tileId)}
					{@const trains = trainsAt(tile.tileId)}
					{#if tile.kind === 'station'}
						<div class="relative grid grid-cols-[32px_1fr] items-center">
							<span class="flex justify-center">
								<span
									class="z-10 size-3.5 rounded-full border-[3px] bg-bg"
									style="border-color:{view.lineColor}"
								></span>
							</span>
							<div class="flex items-baseline gap-2 py-2.5 pr-1">
								<span class="text-[15px] font-semibold leading-tight">{tile.stationName}</span>
								{#if tile.stationNumbering}
									<span class="font-mono text-[10px] text-muted">{tile.stationNumbering}</span>
								{/if}
							</div>
						</div>

						{#each trains as t (t.side + t.trainNo)}
							<div class="relative grid grid-cols-[32px_1fr] items-center">
								<span class="flex justify-center py-1">
									<span class="relative grid place-items-center">
										<span
											class="absolute size-9 rounded-full"
											style="background:color-mix(in oklab, {view.lineColor} 28%, transparent)"
										></span>
										<span class="relative grid size-6 place-items-center rounded-md bg-white" style="color:{view.lineColor}">
											<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2">
												<rect x="5" y="4" width="14" height="13" rx="3" />
												<path d="M8 8h8M8.5 13h.01M15.5 13h.01" stroke-linecap="round" />
											</svg>
										</span>
									</span>
								</span>
								<div class="py-1.5">
									{@render trainCard(t, '停車中')}
								</div>
							</div>
						{/each}
					{:else}
						{#each trains as t (t.side + t.trainNo)}
							<div class="relative grid grid-cols-[32px_1fr] items-center">
								<span class="flex justify-center py-1">
									<span class="relative grid place-items-center">
										<span
											class="absolute size-9 rounded-full"
											style="background:color-mix(in oklab, {view.lineColor} 22%, transparent)"
										></span>
										<span class="relative grid size-6 place-items-center rounded-full text-white" style="background:{view.lineColor}">
											<svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="2">
												<rect x="5" y="4" width="14" height="13" rx="3" />
												<path d="M8 8h8M8.5 13h.01M15.5 13h.01" stroke-linecap="round" />
											</svg>
										</span>
									</span>
								</span>
								<div class="py-1.5">
									{@render trainCard(t, '走行中')}
								</div>
							</div>
						{/each}
					{/if}
				{/each}
			</div>

			{#if view.direction.footer}
				<p class="mt-2 px-1 text-[10px] text-muted/70">{view.direction.footer} 方面</p>
			{/if}
		</section>
	{/if}
</main>

{#snippet trainCard(t: TrainLocationView['trains'][number], status: string)}
	<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-surface px-3 py-2">
		<span class="rounded-full bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold text-muted">
			{status}
		</span>
		<span class="text-[12px] font-semibold text-ink">{t.type || '列車'}</span>
		<span class="text-[12px] text-ink/90">{t.destination} 行</span>
		{#if t.delay > 0}
			<span class="rounded-full bg-warn/15 px-2 py-0.5 text-[10px] font-semibold text-warn">
				遅延 {t.delay} 分
			</span>
		{/if}
		{#if t.cars}
			<span class="text-[10px] text-muted">{t.cars} 両</span>
		{/if}
		<span class="ml-auto font-mono text-[9px] text-muted/70">{t.sideLabel} {t.trainNo}</span>
	</div>
{/snippet}

<button
	type="button"
	onclick={reload}
	disabled={loading || linesLoading}
	aria-label="更新"
	class="fixed bottom-24 right-5 z-20 grid size-13 place-items-center rounded-full bg-jre text-white shadow-xl shadow-black/40 transition active:scale-95 disabled:opacity-60"
>
	<svg viewBox="0 0 24 24" class="size-5.5" fill="none" stroke="currentColor" stroke-width="2.2">
		<path d="M20 11a8 8 0 1 0-2.3 5.7" stroke-linecap="round" />
		<path d="M20 4v7h-7" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
</button>
