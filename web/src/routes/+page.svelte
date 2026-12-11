<script lang="ts">
	import StationInput from '#lib/StationInput.svelte';
	import { duration, fmtDuration, lineTimes, summarize, yen } from '#lib/route';
	import type { Line, Route, Station } from '#lib/types';

	const pad = (n: number) => String(n).padStart(2, '0');
	const WD = ['日', '月', '火', '水', '木', '金', '土'];

	function localDatetime(d: Date) {
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	function defaultWhen() {
		const d = new Date();
		d.setMinutes(Math.ceil((d.getMinutes() + 1) / 5) * 5, 0, 0);
		return localDatetime(d);
	}

	function dateLabel(raw: string) {
		const d = new Date(raw);
		if (Number.isNaN(d.getTime())) return '';
		return `${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`;
	}

	const isWalk = (line: Line) => line.name.includes('徒歩') || line.railKind === 'Go';
	const ridesOf = (route: Route) =>
		route.lines.map((line, index) => ({ line, index })).filter(({ line }) => !isWalk(line));

	const toMin = (t: string) => {
		const [h, m] = t.split(':').map(Number);
		return h * 60 + m;
	};

	function legsOf(route: Route) {
		return ridesOf(route).map(({ line, index }) => ({
			color: line.color ?? '#8b939b',
			badge: badge(line),
			minutes: Math.max(duration(line.from, line.to) ?? Number(line.timeOnBoard) ?? 1, 1),
			transfer: stationNameFor(route, index, 'to'),
			label: line.name
		}));
	}
	const badge = (line: Line) => line.name.replace(/^ＪＲ|^JR/, '').slice(0, 2);

	let from = $state<Station | null>({ valStationId: '22828', stationName: '東京' });
	let to = $state<Station | null>({ valStationId: '22741', stationName: '新宿' });
	let when = $state(defaultWhen());
	let mode = $state<'search' | 'results' | 'detail'>('search');
	let sort = $state<'all' | 'fast' | 'easy' | 'cheap'>('all');
	let jrOnly = $state(false);
	let showWhen = $state(false);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let routes = $state<Route[]>([]);
	let detail = $state<Route | null>(null);
	let toast = $state('');

	let searchedFrom = $state<Station | null>(null);
	let searchedTo = $state<Station | null>(null);
	let searchedWhen = $state('');

	function swap() {
		const tmp = from;
		from = to;
		to = tmp;
	}

	function stationNameFor(route: Route, index: number, side: 'from' | 'to') {
		const start = searchedFrom ?? from;
		const end = searchedTo ?? to;
		if (side === 'from') {
			if (index === 0) return start?.stationName ?? '';
			return route.lines[index - 1].viaList.at(-1)?.name ?? '';
		}
		if (index === route.lines.length - 1) return end?.stationName ?? '';
		return route.lines[index].viaList.at(-1)?.name ?? '';
	}

	const filtered = $derived(
		jrOnly
			? routes.filter(
					(r) => r.lines.filter((l) => !isWalk(l)).every((l) => l.railKind === 'JR')
				)
			: routes
	);

	const sorted = $derived.by(() => {
		const list = [...filtered];
		if (sort === 'fast') {
			list.sort((a, b) => (summarize(a).duration ?? 1e9) - (summarize(b).duration ?? 1e9));
		} else if (sort === 'easy') {
			list.sort((a, b) => summarize(a).transfers - summarize(b).transfers);
		} else if (sort === 'cheap') {
			list.sort(
				(a, b) =>
					Number(a.fareIc ?? a.fare ?? 1e9) - Number(b.fareIc ?? b.fare ?? 1e9)
			);
		}
		return list;
	});

	const best = $derived.by(() => {
		const d = filtered.map((r) => summarize(r).duration ?? 1e9);
		const t = filtered.map((r) => summarize(r).transfers);
		const f = filtered.map((r) => Number(r.fareIc ?? r.fare ?? 1e9));
		return {
			duration: d.length ? Math.min(...d) : 1e9,
			transfers: t.length ? Math.min(...t) : 1e9,
			fare: f.length ? Math.min(...f) : 1e9
		};
	});

	const tagColor: Record<string, string> = { 早: '#2f9e6b', 楽: '#2f7fa8', 安: '#d99a2b' };

	const COL_W = 122;
	const CHART_H = 380;
	const TOP_PAD = 30;

	const chart = $derived.by(() => {
		const items: { route: Route; s: ReturnType<typeof summarize>; dep: number; arr: number }[] = [];
		for (const route of sorted) {
			const s = summarize(route);
			if (!s.depart || !s.arrive) continue;
			items.push({ route, s, dep: toMin(s.depart), arr: toMin(s.arrive) });
		}
		if (!items.length) return null;
		const t0 = Math.min(...items.map((x) => x.dep));
		const t1 = Math.max(...items.map((x) => x.arr));
		const scale = CHART_H / Math.max(t1 - t0, 1);
		const cols = items.map((x, i) => ({
			...x,
			left: i * COL_W,
			top: TOP_PAD + (x.dep - t0) * scale,
			height: Math.max((x.arr - x.dep) * scale, 120)
		}));
		return { cols, height: TOP_PAD + (t1 - t0) * scale + 120 };
	});

	function tagsFor(route: Route) {
		const s = summarize(route);
		const fare = Number(route.fareIc ?? route.fare ?? 1e9);
		return [
			s.duration === best.duration ? '早' : '',
			s.transfers === best.transfers ? '楽' : '',
			fare === best.fare ? '安' : ''
		].filter(Boolean);
	}

	async function search(event?: SubmitEvent) {
		event?.preventDefault();
		if (!from || !to) {
			error = '出発駅と到着駅を選んでください';
			return;
		}
		if (from.valStationId === to.valStationId) {
			error = '出発駅と到着駅が同じです';
			return;
		}

		const [date, time] = when.split('T');
		const qs = new URLSearchParams({
			from: from.valStationId,
			to: to.valStationId,
			fromName: from.stationName,
			toName: to.stationName,
			date: date.replaceAll('-', ''),
			time: time.replace(':', '')
		});

		loading = true;
		error = null;
		routes = [];
		try {
			const res = await fetch(`/api/routes?${qs}`);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			routes = data.routes ?? [];
			searchedFrom = from;
			searchedTo = to;
			searchedWhen = when;
			mode = 'results';
		} catch (err) {
			error = String(err);
		} finally {
			loading = false;
		}
	}

	function openDetail(route: Route) {
		detail = route;
		mode = 'detail';
	}

	async function share() {
		if (!detail) return;
		const s = summarize(detail);
		const text = `${s.depart} ${searchedFrom?.stationName} → ${searchedTo?.stationName} ${s.arrive} / ${detail.lines
			.map((l) => l.name)
			.join(' → ')}`;
		try {
			if (navigator.share) {
				await navigator.share({ title: '乗り換え案内', text });
			} else {
				await navigator.clipboard.writeText(text);
				toast = '経路をコピーしました';
				setTimeout(() => (toast = ''), 1800);
			}
		} catch {
			/* キャンセル */
		}
	}

	const tabs = [
		{ key: 'all', label: 'すべて' },
		{ key: 'fast', label: '早' },
		{ key: 'easy', label: '楽' },
		{ key: 'cheap', label: '安' }
	] as const;

	function timeOfWhen(raw: string) {
		return raw.split('T')[1] ?? '';
	}

	const chevron =
		'M9 6l6 6-6 6';
</script>

<svelte:head>
	<title>乗り換え案内 · jreast</title>
</svelte:head>

{#if mode === 'search'}
	<main class="mx-auto flex min-h-[calc(100dvh-5rem)] max-w-2xl flex-col px-5 pt-1">
		<header class="grid grid-cols-3 items-center py-2.5">
			<span class="text-[10px] font-bold tracking-[0.18em] text-muted">JR EAST</span>
			<span class="relative justify-self-center text-[13px] font-semibold text-jre">
				検索
				<span class="absolute inset-x-0 -bottom-1.5 h-0.5 rounded-full bg-jre"></span>
			</span>
			<a href="/trainlocation" class="justify-self-end text-[12px] font-semibold text-ink">走行位置</a>
		</header>

		<form onsubmit={search} class="flex flex-1 flex-col">
			<div class="flex flex-1 flex-col justify-center pb-4">
				<div class="relative flex flex-col items-center gap-7">
					<div class="flex items-baseline justify-center gap-2">
						<div class="w-[min(66vw,16rem)]">
							<StationInput variant="hero" placeholder="駅名" bind:value={from} />
						</div>
						<span class="shrink-0 text-[13px] font-semibold text-ink">から</span>
					</div>

					<button
						type="button"
						onclick={swap}
						aria-label="出発と到着を入れ替え"
						class="absolute left-0 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-surface-2 text-muted transition active:scale-95"
					>
						<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.2">
							<path d="M7 4v13m0 0-3-3m3 3 3-3M17 20V7m0 0-3 3m3-3 3 3" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
					</button>

					<div class="flex items-baseline justify-center gap-2">
						<div class="w-[min(66vw,16rem)]">
							<StationInput variant="hero" placeholder="駅名" bind:value={to} />
						</div>
						<span class="shrink-0 text-[13px] font-semibold text-ink">まで</span>
					</div>
				</div>

				<div class="mt-6 flex flex-col items-center gap-3">
					{#if showWhen}
						<input
							type="datetime-local"
							bind:value={when}
							class="rounded-xl border border-line bg-surface-2 px-3 py-2 text-center text-[13px] text-jre outline-none focus:border-jre/60"
						/>
					{:else}
						<button
							type="button"
							onclick={() => (showWhen = true)}
							class="text-[13px] font-semibold text-jre"
						>
							{timeOfWhen(when)} 出発
						</button>
					{/if}

					<button
						type="submit"
						disabled={loading}
						class="grid size-24 place-items-center rounded-full bg-jre text-[27px] font-bold tracking-tight text-white shadow-[0_12px_40px_-10px_rgba(47,158,107,0.65)] transition active:scale-95 disabled:opacity-60"
					>
						{loading ? '…' : 'GO!'}
					</button>
				</div>

				{#if error}
					<p class="mt-4 text-center text-[12px] text-danger">{error}</p>
				{/if}
			</div>

			<div class="grid grid-cols-2 gap-2 pb-3">
				<button
					type="button"
					onclick={() => (showWhen = !showWhen)}
					class="rounded-lg bg-surface px-2 py-2.5 text-[11px] font-semibold transition {showWhen
						? 'text-jre'
						: 'text-muted'}"
				>
					日時指定
				</button>
				<button
					type="button"
					onclick={() => (jrOnly = !jrOnly)}
					class="rounded-lg bg-surface px-2 py-2.5 text-[11px] font-semibold transition {jrOnly
						? 'text-jre'
						: 'text-muted'}"
				>
					JRのみ
				</button>
			</div>
		</form>
	</main>
{:else if mode === 'results'}
	<main class="mx-auto max-w-2xl">
		<header class="px-5 pt-2">
			<div class="grid grid-cols-3 items-center">
				<button
					type="button"
					onclick={() => (mode = 'search')}
					aria-label="検索に戻る"
					class="justify-self-start rounded-full p-1.5 text-muted transition hover:text-ink"
				>
					<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M15 5l-7 7 7 7" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				</button>
				<div class="text-center">
					<p class="text-[15px] font-bold leading-tight">
						{searchedFrom?.stationName} → {searchedTo?.stationName}
					</p>
					<p class="mt-0.5 text-[10px] text-muted">
						{dateLabel(searchedWhen)} {timeOfWhen(searchedWhen)} 出発
					</p>
				</div>
				<span></span>
			</div>

			<div class="mt-3 flex border-b border-white/[0.06]">
				{#each tabs as tab (tab.key)}
					<button
						type="button"
						onclick={() => (sort = tab.key)}
						class="relative flex-1 pb-2.5 pt-1 text-[13px] font-semibold transition-colors {sort ===
						tab.key
							? 'text-jre'
							: 'text-muted'}"
					>
						{tab.label}
						{#if sort === tab.key}
							<span class="absolute inset-x-5 -bottom-px h-0.5 rounded-full bg-jre"></span>
						{/if}
					</button>
				{/each}
			</div>
		</header>

		{#if !chart}
			<p class="px-5 py-16 text-center text-[13px] text-muted">経路が見つかりませんでした。</p>
		{:else}
			<div class="no-scrollbar overflow-x-auto pb-2">
				<div
					class="relative"
					style="height:{chart.height}px; width:{chart.cols.length * COL_W}px"
				>
					{#each chart.cols as col, ci (ci)}
						{@const legs = legsOf(col.route)}
						<div class="absolute px-1" style="left:{col.left}px; top:{col.top}px; width:118px">
							<div class="flex items-baseline justify-between px-0.5">
								<span class="font-mono text-[13px] font-bold leading-none tabular-nums">
									{col.s.depart}
								</span>
								<span class="text-[10px] text-muted">{fmtDuration(col.s.duration)}</span>
							</div>

							<button
								type="button"
								onclick={() => openDetail(col.route)}
								class="relative mt-1.5 block w-full text-left transition active:scale-[0.99]"
								style="height:{col.height}px"
							>
								<span class="absolute inset-0 rounded-[26px] bg-[#26292d]"></span>
								<span class="absolute inset-x-0 top-3 bottom-3 flex flex-col items-center">
									{#each legs as leg, li (li)}
										<span
											class="relative flex w-full flex-col items-center"
											style="flex:{leg.minutes} 1 0%"
										>
											<span
												class="absolute inset-y-0 left-1/2 w-6 -translate-x-1/2 rounded-full"
												style="background:{leg.color}"
											></span>
											<span
												class="relative z-10 mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-black/25 text-[8px] font-bold leading-none text-white"
												style="background:{leg.color}"
											>
												{leg.badge}
											</span>
											{#if li < legs.length - 1}
												<span
													class="relative z-10 my-auto max-w-[84px] truncate rounded bg-[#26292d]/95 px-1 text-center text-[9px] font-semibold leading-tight text-ink"
												>
													{leg.transfer}
												</span>
											{/if}
										</span>
									{/each}
								</span>
							</button>

							<div class="relative z-10 -mt-3 flex justify-center">
								<span class="rounded-full border border-white/10 bg-bg px-2 py-0.5 text-[9px] text-muted">
									乗換 {col.s.transfers}回
								</span>
							</div>
							<p class="mt-1 text-center font-mono text-[15px] font-bold leading-none tabular-nums">
								{col.s.arrive}
							</p>
							<p class="mt-1 text-center text-[10px] text-muted">
								{yen(col.route.fareIc ?? col.route.fare)}
							</p>
							<div class="mt-1 flex justify-center gap-1">
								{#each tagsFor(col.route) as tag (tag)}
									<span
										class="rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none text-white"
										style="background:{tagColor[tag]}"
									>
										{tag}
									</span>
								{/each}
							</div>
						</div>
					{/each}
				</div>
			</div>
			<p class="px-5 pb-4 pt-1 text-[10px] text-muted/70">
				縦軸は時刻。経路をタップすると詳細を表示します。
			</p>
		{/if}
	</main>
{:else if mode === 'detail' && detail}
	{@const s = summarize(detail)}
	<main class="mx-auto max-w-2xl px-4 pb-6">
		<header class="relative flex items-center justify-center py-3">
			<button
				type="button"
				onclick={() => (mode = 'results')}
				aria-label="経路一覧に戻る"
				class="absolute left-0 rounded-full p-1.5 text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M15 5l-7 7 7 7" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<div class="text-center">
				<p class="font-mono text-[16px] font-bold leading-none tabular-nums">
					{s.depart ?? '—'} → {s.arrive ?? '—'}
				</p>
				<p class="mt-1 text-[10px] text-muted">{dateLabel(searchedWhen)}</p>
			</div>
			<button
				type="button"
				onclick={share}
				aria-label="共有"
				class="absolute right-0 rounded-full p-1.5 text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="1.8">
					<path d="M12 3v12M12 3 8 7m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
		</header>

		{#if toast}
			<p class="mb-2 text-center text-[11px] text-jre">{toast}</p>
		{/if}

		<div class="border-t border-white/[0.06] pt-4">
			<div class="flex items-center gap-2 px-1">
				<span class="text-[17px] font-bold">{searchedFrom?.stationName}</span>
				<span class="grid size-5 place-items-center rounded-full bg-jre text-white">
					<svg viewBox="0 0 24 24" class="size-3" fill="none" stroke="currentColor" stroke-width="3">
						<path d={chevron} stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				</span>
			</div>
			<button
				type="button"
				onclick={() => (mode = 'search')}
				class="mt-2 rounded-md border border-line px-2 py-1 text-[10px] text-muted"
			>
				出発時刻を変更
				<svg viewBox="0 0 24 24" class="inline size-3 align-[-2px]" fill="none" stroke="currentColor" stroke-width="2.5">
					<path d={chevron} stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
		</div>

		<ol class="mt-4">
			{#each detail.lines as line, li (li)}
				{@const walk = isWalk(line)}
				{@const times = lineTimes(detail, li)}
				{#if walk}
					<li class="flex items-start gap-2 py-1 pl-[52px]">
						<span class="text-[15px] font-bold">{stationNameFor(detail, li, 'from')}</span>
						<span class="mt-0.5 grid size-4.5 place-items-center rounded-full bg-jre text-white">
							<svg viewBox="0 0 24 24" class="size-2.5" fill="none" stroke="currentColor" stroke-width="3">
								<path d={chevron} stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						</span>
						<svg viewBox="0 0 24 24" class="mt-0.5 size-4 text-muted" fill="none" stroke="currentColor" stroke-width="1.8">
							<circle cx="13" cy="4.5" r="1.7" />
							<path d="M13.5 8.5 11 11l1.5 2.5L10 18m3.5-9.5 2 2.5H19M12.5 13.5l3 4.5" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
						<span class="mt-0.5 text-[11px] text-muted">{line.timeOnBoard ?? '—'}分</span>
					</li>
				{:else}
					<li class="flex gap-3">
						<div class="w-10 shrink-0 pt-2 text-right">
							<p class="font-mono text-[13px] font-semibold leading-none tabular-nums">
								{times.depart ?? '—'}
							</p>
							{#if line.from.platformName}
								<p class="mt-1.5 inline-block rounded border border-line px-1 py-px text-[9px] text-muted">
									{line.from.platformName}番線
								</p>
							{/if}
						</div>

						<div class="relative flex w-7 shrink-0 flex-col items-center">
							<span
								class="z-10 grid size-7 place-items-center rounded-full text-[9px] font-bold leading-none text-white"
								style="background:{line.color ?? '#8b939b'}"
							>
								{badge(line)}
							</span>
							<span
								class="my-1 w-1.5 flex-1 rounded-full"
								style="background:{line.color ?? '#8b939b'}"
							></span>
							<span class="pb-1 font-mono text-[10px] text-muted">{times.arrive ?? '—'}</span>
						</div>

						<div class="min-w-0 flex-1 pb-4 pt-1.5">
							<p class="text-[15px] font-bold leading-tight">{line.name}</p>
							<p class="mt-0.5 truncate text-[10px] text-muted">
								{stationNameFor(detail, li, 'from')} → {stationNameFor(detail, li, 'to')}
								{#if line.boundFor}
									<span class="text-muted/70">・{line.boundFor}行</span>
								{/if}
								{#if line.timeOnBoard && !line.boundFor}
									<span class="text-muted/70">・{line.timeOnBoard}分</span>
								{/if}
							</p>

							{#if line.hasServiceStatus && line.serviceStatus?.delayStatus}
								<div class="mt-2 flex items-center gap-2.5 rounded-lg bg-surface px-3 py-2">
									<svg viewBox="0 0 24 24" class="size-4 shrink-0 text-warn" fill="currentColor">
										<path d="M12 3 2.5 20h19L12 3Zm0 5.5a1 1 0 0 1 1 1v4.5a1 1 0 0 1-2 0V9.5a1 1 0 0 1 1-1Zm0 8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z" />
									</svg>
									<div class="min-w-0 flex-1">
										<p class="text-[11px] font-semibold leading-snug text-ink">
											{line.serviceStatus.delayStatus}
											{#if line.serviceStatus.delayMinute}
												<span class="ml-1 font-normal text-muted">{line.serviceStatus.delayMinute}</span>
											{/if}
										</p>
										{#if line.serviceStatus.delayReason}
											<p class="text-[10px] leading-snug text-muted">{line.serviceStatus.delayReason}</p>
										{/if}
									</div>
									<svg viewBox="0 0 24 24" class="size-4 shrink-0 text-muted/60" fill="none" stroke="currentColor" stroke-width="2">
										<path d={chevron} stroke-linecap="round" stroke-linejoin="round" />
									</svg>
								</div>
							{/if}
						</div>
					</li>
				{/if}
			{/each}
		</ol>

		<div class="mt-1 flex items-center gap-2 px-1">
			<span class="text-[17px] font-bold">{searchedTo?.stationName}</span>
			<span class="grid size-5 place-items-center rounded-full bg-jre text-white">
				<svg viewBox="0 0 24 24" class="size-3" fill="none" stroke="currentColor" stroke-width="3">
					<path d={chevron} stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</span>
			<span class="ml-auto font-mono text-[13px] text-muted">{s.arrive ?? '—'}</span>
		</div>
	</main>
{/if}
