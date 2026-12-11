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
</script>

<main class="mx-auto max-w-3xl px-5 py-10">
	<header class="mb-8">
		<div class="flex items-baseline justify-between gap-4">
			<h1 class="text-lg font-semibold tracking-tight">走行位置</h1>
			<a href="/" class="text-xs text-neutral-500 underline-offset-2 hover:underline">乗り換え案内へ</a>
		</div>
		<p class="mt-1 text-sm text-neutral-500">
			JR東日本アプリの <code class="font-mono text-[11px]">/com/api/trainlocation/lines</code> と
			<code class="font-mono text-[11px]">blob/…/train_&lt;screenCode&gt;.json</code> から列車の位置を描く。
		</p>
	</header>

	<form
		onsubmit={(e) => {
			e.preventDefault();
			loadLines();
		}}
		class="rounded border border-neutral-200 p-4 dark:border-neutral-800"
	>
		<div class="grid gap-3 sm:grid-cols-[1fr_auto]">
			<StationInput label="駅" bind:value={station} />
			<button
				type="submit"
				disabled={linesLoading}
				class="self-end rounded bg-neutral-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900"
			>
				{linesLoading ? '取得中' : '路線を表示'}
			</button>
		</div>
		{#if linesError}
			<p class="mt-3 text-sm text-red-600 dark:text-red-400">{linesError}</p>
		{/if}
	</form>

	{#if lines.length}
		<section class="mt-6">
			<h2 class="mb-2 text-xs font-medium text-neutral-500">
				{loadedStation} の路線（{lines.length}）
			</h2>
			<div class="flex flex-wrap gap-2">
				{#each lines as line (line.screenCode)}
					<button
						type="button"
						onclick={() => selectLine(line)}
						class="flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition {selected ===
						line.screenCode
							? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900'
							: 'border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'}"
					>
						<span
							class="size-2 shrink-0 rounded-full"
							style="background:{line.lineColor ? `#${line.lineColor}` : '#888'}"
						></span>
						{line.lineName}
						{#if line.section}
							<span class="text-[11px] opacity-60">{line.section}</span>
						{/if}
						{#if line.openType !== '1'}
							<span class="rounded border border-current px-1 text-[10px] opacity-50">外部</span>
						{/if}
					</button>
				{/each}
			</div>
		</section>
	{/if}

	{#if loading}
		<p class="mt-6 text-sm text-neutral-500">読み込み中…</p>
	{:else if error}
		<p class="mt-6 break-all text-sm text-red-600 dark:text-red-400">{error}</p>
	{/if}

	{#if view}
		<section class="mt-8">
			<div class="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<h2 class="text-base font-semibold">{view.lineName}</h2>
				{#if view.dateTime}
					<span class="font-mono text-[11px] text-neutral-500">
						更新 {fmtUpdated(view.dateTime)}
					</span>
				{/if}
				<span class="ml-auto text-[11px] text-neutral-400">
					{view.trains.length}本
				</span>
			</div>
			{#if view.direction.header}
				<p class="mb-2 text-[11px] text-neutral-400">{view.direction.header} 方面</p>
			{/if}

			<ol class="relative ml-1 border-l-2" style="border-color:{view.lineColor}">
				{#each view.tiles as tile (tile.tileId)}
					{@const trains = trainsAt(tile.tileId)}
					{#if tile.kind === 'station'}
						<li class="relative flex items-start gap-3 pl-4 {trains.length ? 'py-2.5' : 'py-1.5'}">
							<span
								class="absolute -left-[min(0.5rem,5px)] top-3 size-2.5 -translate-x-1/2 rounded-full border-2 bg-white dark:bg-neutral-950"
								style="border-color:{view.lineColor}"
							></span>
							<div class="min-w-0 flex-1">
								<div class="flex items-baseline gap-2">
									<span class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
										{tile.stationName}
									</span>
									{#if tile.stationNumbering}
										<span class="font-mono text-[10px] text-neutral-400">{tile.stationNumbering}</span>
									{/if}
								</div>
								{#if trains.length}
									<ul class="mt-1 flex flex-col gap-1">
										{#each trains as t (t.side + t.trainNo)}
											<li class="flex flex-wrap items-baseline gap-x-2 text-[11px]">
												<span
													class="rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
													style="background:{view.lineColor}"
												>
													{t.sideLabel}・停車中
												</span>
												<span class="font-mono text-neutral-500">{t.trainNo}</span>
												<span class="text-neutral-700 dark:text-neutral-300">{t.type} {t.destination}行</span>
												{#if t.delay > 0}
													<span class="text-red-600 dark:text-red-400">遅延{t.delay}分</span>
												{/if}
												{#if t.cars}
													<span class="text-neutral-400">{t.cars}両</span>
												{/if}
											</li>
										{/each}
									</ul>
								{/if}
							</div>
						</li>
					{:else}
						<li class="relative pl-4 {trains.length ? 'py-2' : 'py-1'}">
							{#if trains.length}
								<ul class="flex flex-col gap-1">
									{#each trains as t (t.side + t.trainNo)}
										<li class="flex flex-wrap items-baseline gap-x-2 text-[11px]">
											<span
												class="rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
												style="background:{view.lineColor}"
											>
												{t.sideLabel}・走行中
											</span>
											<span class="font-mono text-neutral-500">{t.trainNo}</span>
											<span class="text-neutral-700 dark:text-neutral-300">{t.type} {t.destination}行</span>
											{#if t.delay > 0}
												<span class="text-red-600 dark:text-red-400">遅延{t.delay}分</span>
											{/if}
											{#if t.cars}
												<span class="text-neutral-400">{t.cars}両</span>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}
						</li>
					{/if}
				{/each}
			</ol>

			{#if view.direction.footer}
				<p class="mt-2 text-[11px] text-neutral-400">{view.direction.footer} 方面</p>
			{/if}
		</section>
	{/if}
</main>
