<script lang="ts">
	import StationInput from '#lib/StationInput.svelte';
	import { fmtDuration, summarize, yen } from '#lib/route';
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

<main class="mx-auto max-w-3xl px-5 py-10">
	<header class="mb-8">
		<div class="flex items-baseline justify-between gap-4">
			<h1 class="text-lg font-semibold tracking-tight">jreast</h1>
			<a href="/trainlocation" class="text-xs text-neutral-500 underline-offset-2 hover:underline">走行位置へ</a>
		</div>
		<p class="mt-1 text-sm text-neutral-500">
			JR東日本アプリの内部 API（<code class="font-mono text-[11px]">/com/api/mix/routes</code>）で経路を引く。
		</p>
	</header>

	<form onsubmit={search} class="rounded border border-neutral-200 p-4 dark:border-neutral-800">
		<div class="grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
			<StationInput label="出発" bind:value={from} />
			<div class="flex items-end justify-center pb-1">
				<button
					type="button"
					onclick={swap}
					title="入れ替え"
					class="rounded border border-neutral-300 px-2.5 py-2 text-sm text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
				>
					⇄
				</button>
			</div>
			<StationInput label="到着" bind:value={to} />
		</div>

		<div class="mt-3 flex flex-wrap items-end gap-3">
			<label class="flex flex-col gap-1 text-xs text-neutral-500">
				日時
				<input
					type="datetime-local"
					bind:value={when}
					class="rounded border border-neutral-300 bg-transparent px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:text-neutral-100 dark:focus:border-neutral-300"
				/>
			</label>
			<button
				type="submit"
				disabled={loading}
				class="rounded bg-neutral-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900"
			>
				{loading ? '検索中' : '検索'}
			</button>
		</div>

		{#if error}
			<p class="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>
		{/if}
	</form>

	<section class="mt-6">
		{#if searched && !loading && routes.length === 0 && !error}
			<p class="text-sm text-neutral-500">経路が見つかりませんでした。</p>
		{/if}

		<div class="flex flex-col gap-3">
			{#each routes as route, ri (ri)}
				{@const s = summarize(route)}
				<article
					class="overflow-hidden rounded border border-neutral-200 dark:border-neutral-800"
				>
					<div
						class="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-neutral-200 bg-neutral-50 px-4 py-2.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"
					>
						<span class="font-mono text-base font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
							{s.depart ?? '—'} → {s.arrive ?? '—'}
						</span>
						<span class="font-medium text-neutral-700 dark:text-neutral-300">{fmtDuration(s.duration)}</span>
						<span class="text-neutral-500">乗換 {s.transfers}回</span>
						<span class="ml-auto text-neutral-600 dark:text-neutral-400">
							{yen(route.fareIc ?? route.fare)}
						</span>
					</div>

					<ol class="px-4 py-3">
						{#each route.lines as line, li (li)}
							<li class="flex gap-3 py-1.5">
								<span
									class="mt-1.5 w-1 shrink-0 self-stretch rounded-full"
									style="background:{line.color ?? '#888'}"
								></span>
								<div class="min-w-0 flex-1">
									<div class="flex items-baseline justify-between gap-2">
										<span class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
											{line.name}
										</span>
										<span class="shrink-0 font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-400">
											{line.from.viaTimetable?.departure?.date ?? '—'}–{line.to.viaTimetable?.arrival?.date ??
												line.to.viaTimetable?.departure?.date ??
												'—'}
										</span>
									</div>
									<p class="mt-0.5 truncate text-xs text-neutral-500">
										{stationNameFor(route, li, 'from')}
										{#if line.from.platformName}
											<span class="text-neutral-400">・{line.from.platformName}番線</span>
										{/if}
										→ {stationNameFor(route, li, 'to')}
										{#if line.to.platformName}
											<span class="text-neutral-400">・{line.to.platformName}番線</span>
										{/if}
										{#if line.boundFor}
											<span class="text-neutral-400">（{line.boundFor}）</span>
										{/if}
									</p>
								</div>
							</li>
						{/each}
					</ol>

					{#if s.distanceM}
						<p class="border-t border-neutral-100 px-4 py-1.5 font-mono text-[11px] text-neutral-400 dark:border-neutral-900">
							{(s.distanceM / 1000).toFixed(1)}km
						</p>
					{/if}
				</article>
			{/each}
		</div>
	</section>
</main>
