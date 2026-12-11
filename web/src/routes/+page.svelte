<script lang="ts">
	import StationInput from '#lib/StationInput.svelte';
	import { fmtDuration, lineTimes, summarize, yen } from '#lib/route';
	import type { Route, Station } from '#lib/types';

	const pad = (n: number) => String(n).padStart(2, '0');

	function localDatetime(d: Date) {
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	// 現在時刻を5分単位に切り上げる
	function defaultWhen() {
		const d = new Date();
		d.setMinutes(Math.ceil((d.getMinutes() + 1) / 5) * 5, 0, 0);
		return localDatetime(d);
	}

	let from = $state<Station | null>({ valStationId: '22828', stationName: '東京' });
	let to = $state<Station | null>({ valStationId: '22741', stationName: '新宿' });
	let when = $state(defaultWhen());
	let loading = $state(false);
	let error = $state<string | null>(null);
	let routes = $state<Route[]>([]);
	let searched = $state(false);

	const isWalk = (line: Route['lines'][number]) =>
		line.name.includes('徒歩') || line.railKind === 'Go';

	function swap() {
		const tmp = from;
		from = to;
		to = tmp;
	}

	function stationNameFor(route: Route, index: number, side: 'from' | 'to') {
		if (side === 'from') {
			if (index === 0) return from?.stationName ?? '';
			return route.lines[index - 1].viaList.at(-1)?.name ?? '';
		}
		if (index === route.lines.length - 1) return to?.stationName ?? '';
		return route.lines[index].viaList.at(-1)?.name ?? '';
	}

	async function search(event: SubmitEvent) {
		event.preventDefault();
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
		searched = false;
		try {
			const res = await fetch(`/api/routes?${qs}`);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			routes = data.routes ?? [];
		} catch (err) {
			error = String(err);
		} finally {
			loading = false;
			searched = true;
		}
	}
</script>

<svelte:head>
	<title>乗り換え案内 · jreast</title>
</svelte:head>

<main class="mx-auto max-w-2xl px-4 pt-6">
	<header class="mb-5 flex items-end justify-between gap-4 px-1">
		<div>
			<p class="text-[10px] font-semibold tracking-[0.22em] text-jre">JR EAST</p>
			<h1 class="mt-1 text-[22px] font-bold leading-none tracking-tight">乗り換え案内</h1>
		</div>
		<p class="pb-0.5 text-[11px] text-muted">内部 API ビューア</p>
	</header>

	<form onsubmit={search} class="rounded-3xl bg-surface p-4">
		<div class="flex items-stretch gap-2">
			<div class="flex min-w-0 flex-1 flex-col gap-2.5">
				<StationInput label="出発" bind:value={from} />
				<StationInput label="到着" bind:value={to} />
			</div>
			<button
				type="button"
				onclick={swap}
				title="出発と到着を入れ替え"
				aria-label="出発と到着を入れ替え"
				class="my-auto grid size-10 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-muted transition hover:text-ink active:scale-95"
			>
				<svg viewBox="0 0 24 24" class="size-4.5" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M7 4v13m0 0-3-3m3 3 3-3M17 20V7m0 0-3 3m3-3 3 3" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
		</div>

		<div class="mt-4 flex items-center gap-3">
			<label class="min-w-0 flex-1">
				<span class="mb-1 block text-[10px] font-semibold tracking-[0.14em] text-muted">日時</span>
				<input
					type="datetime-local"
					bind:value={when}
					class="w-full rounded-2xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-ink outline-none transition focus:border-jre/70 focus:ring-2 focus:ring-jre/25"
				/>
			</label>
			<button
				type="submit"
				disabled={loading}
				class="mt-5 grid size-16 shrink-0 place-items-center rounded-full bg-jre text-[17px] font-bold tracking-wide text-white shadow-lg shadow-jre/25 transition active:scale-95 disabled:opacity-50"
			>
				{loading ? '…' : 'GO!'}
			</button>
		</div>

		{#if error}
			<p class="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-[12px] text-danger">{error}</p>
		{/if}
	</form>

	<section class="mt-6">
		{#if loading}
			<div class="flex flex-col gap-3">
				{#each [0, 1, 2] as i (i)}
					<div class="h-36 animate-pulse rounded-2xl bg-surface" style="animation-delay:{i * 120}ms"></div>
				{/each}
			</div>
		{:else if searched && !error}
			<div class="mb-2.5 flex items-baseline justify-between px-1">
				<h2 class="text-[13px] font-semibold text-ink">検索結果</h2>
				<span class="text-[11px] text-muted">{routes.length} 件</span>
			</div>

			{#if routes.length === 0}
				<p class="rounded-2xl bg-surface px-4 py-6 text-center text-sm text-muted">
					経路が見つかりませんでした。
				</p>
			{/if}

			<div class="flex flex-col gap-3">
				{#each routes as route, ri (ri)}
					{@const s = summarize(route)}
					<article class="overflow-hidden rounded-2xl bg-surface">
						<div class="px-4 pt-3.5">
							<div class="flex items-baseline gap-2">
								<span class="font-mono text-[23px] font-bold leading-none tracking-tight tabular-nums">
									{s.depart ?? '—'}
								</span>
								<svg viewBox="0 0 24 24" class="size-3.5 translate-y-0.5 text-muted" fill="none" stroke="currentColor" stroke-width="2.4">
									<path d="M5 12h13m0 0-5-5m5 5-5 5" stroke-linecap="round" stroke-linejoin="round" />
								</svg>
								<span class="font-mono text-[23px] font-bold leading-none tracking-tight tabular-nums">
									{s.arrive ?? '—'}
								</span>
								<span class="ml-auto text-[11px] text-muted">{fmtDuration(s.duration)}</span>
							</div>
							<div class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
								<span>乗換 {s.transfers} 回</span>
								<span class="opacity-40">·</span>
								<span>{yen(route.fareIc ?? route.fare)}</span>
								{#if s.distanceM}
									<span class="opacity-40">·</span>
									<span>{(s.distanceM / 1000).toFixed(1)}km</span>
								{/if}
							</div>
						</div>

						<ol class="mt-3 px-4 pb-2">
							{#each route.lines as line, li (li)}
								{@const walk = isWalk(line)}
								{@const times = lineTimes(route, li)}
								<li class="flex gap-3">
									<div class="relative w-4 shrink-0">
										{#if walk}
											<span class="absolute left-1/2 top-2 size-2.5 -translate-x-1/2 rounded-full border-2 border-line bg-surface"></span>
										{:else}
											<span
												class="absolute left-1/2 top-2 size-2.5 -translate-x-1/2 rounded-full ring-2 ring-surface"
												style="background:{line.color ?? '#8d99a3'}"
											></span>
										{/if}
										{#if li < route.lines.length - 1}
											<span
												class="absolute left-1/2 top-6 bottom-0 w-[3px] -translate-x-1/2 rounded-full {walk
													? 'border-l-2 border-dashed border-line bg-transparent'
													: ''}"
												style={walk ? '' : `background:${line.color ?? '#8d99a3'};opacity:0.85`}
											></span>
										{/if}
									</div>

									<div class="min-w-0 flex-1 pb-4">
										<div class="flex items-baseline gap-2">
											<span class="min-w-0 truncate text-[13.5px] font-semibold {walk ? 'text-muted' : ''}">
												{#if walk}
													徒歩
												{:else}
													{line.name}
												{/if}
											</span>
											{#if walk && line.timeOnBoard}
												<span class="shrink-0 text-[11px] text-muted">{line.timeOnBoard}分</span>
											{:else}
												<span class="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-muted">
													{times.depart ?? '—'}–{times.arrive ?? '—'}
												</span>
											{/if}
										</div>

										{#if !walk}
											<p class="mt-0.5 truncate text-[11px] text-muted">
												{stationNameFor(route, li, 'from')} → {stationNameFor(route, li, 'to')}
												{#if line.boundFor}
													<span class="text-muted/70">・{line.boundFor} 方面</span>
												{/if}
											</p>

											{#if line.from.platformName || line.to.platformName}
												<div class="mt-1.5 flex flex-wrap gap-1.5">
													{#if line.from.platformName}
														<span class="rounded-md border border-line px-1.5 py-0.5 text-[10px] text-muted">
															{line.from.platformName} 番線 発
														</span>
													{/if}
													{#if line.to.platformName}
														<span class="rounded-md border border-line px-1.5 py-0.5 text-[10px] text-muted">
															{line.to.platformName} 番線 着
														</span>
													{/if}
												</div>
											{/if}

											{#if line.hasServiceStatus && line.serviceStatus?.delayStatus}
												<div class="mt-2 flex items-start gap-2 rounded-xl border border-warn/25 bg-warn/10 px-2.5 py-2">
													<svg viewBox="0 0 24 24" class="mt-px size-3.5 shrink-0 text-warn" fill="currentColor">
														<path d="M12 3 2.5 20h19L12 3Zm0 5.5a1 1 0 0 1 1 1v4.5a1 1 0 0 1-2 0V9.5a1 1 0 0 1 1-1Zm0 8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z" />
													</svg>
													<div class="min-w-0">
														<p class="text-[11px] font-semibold leading-snug text-warn">
															{line.serviceStatus.delayStatus}
															{#if line.serviceStatus.delayMinute}
																<span class="ml-1 font-normal">{line.serviceStatus.delayMinute}</span>
															{/if}
														</p>
														{#if line.serviceStatus.delayReason}
															<p class="mt-0.5 text-[10px] leading-snug text-warn/80">
																{line.serviceStatus.delayReason}
															</p>
														{/if}
													</div>
												</div>
											{/if}
										{/if}
									</div>
								</li>
							{/each}
						</ol>
					</article>
				{/each}
			</div>
		{/if}
	</section>
</main>
