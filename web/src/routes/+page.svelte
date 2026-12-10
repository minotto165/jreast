<script lang="ts">
	type Tab = 'route' | 'status' | 'position';

	type Route = {
		index: number;
		depart: string;
		arrive: string;
		durationMin: number;
		rideMin: number;
		transfers: number;
		fare: number;
		distanceKm: number;
		lines: string[];
	};
	type LineStatus = { lineId: string; name: string; status: string; delayMinutes: number };
	type LineRow = { lineId: string; lineName: string; dokotrainId: string; dokotrainName: string };
	type TrainPosition = {
		trainId: string;
		bound: string;
		from: string;
		to: string;
		state: 'running' | 'stopped';
		at: string;
		next: string;
		dest: string;
	};

	let tab = $state<Tab>('route');

	// 経路
	let from = $state('東京');
	let to = $state('新宿');
	let routes = $state<Route[]>([]);
	let routeLoading = $state(false);
	let routeError = $state<string | null>(null);

	// 運行情報
	let statuses = $state<LineStatus[]>([]);
	let statusLoading = $state(false);

	// 走行位置
	let lineList = $state<LineRow[]>([]);
	let lineId = $state('');
	let positions = $state<TrainPosition[]>([]);
	let posLine = $state('');
	let posLoading = $state(false);
	let posAt = $state<string>('');

	async function searchRoute(event: SubmitEvent) {
		event.preventDefault();
		routeLoading = true;
		routeError = null;
		routes = [];
		try {
			const res = await fetch(`/api/route?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
			const data = await res.json();
			if (data.error) routeError = data.error;
			else routes = data.routes;
		} catch (err) {
			routeError = String(err);
		} finally {
			routeLoading = false;
		}
	}

	async function loadStatus() {
		if (statusLoading || statuses.length) return;
		statusLoading = true;
		try {
			statuses = await (await fetch('/api/dokotrain?kind=status')).json();
		} finally {
			statusLoading = false;
		}
	}

	async function loadLines() {
		if (lineList.length) return;
		lineList = await (await fetch('/api/dokotrain?kind=lines')).json();
	}

	async function loadPositions() {
		if (!lineId) return;
		posLoading = true;
		try {
			const res = await fetch(`/api/dokotrain?kind=positions&line=${lineId}`);
			const data = await res.json();
			posLine = data.line ?? '';
			positions = data.positions ?? [];
			posAt = new Date().toLocaleTimeString('ja-JP');
		} finally {
			posLoading = false;
		}
	}

	function selectTab(next: Tab) {
		tab = next;
		if (next === 'status') loadStatus();
		if (next === 'position') loadLines();
	}

	const badge = (s: string) =>
		s === '平常運転'
			? 'bg-neutral-100 text-neutral-600'
			: s === '遅延'
				? 'bg-amber-100 text-amber-800'
				: s === '運転見合わせ'
					? 'bg-red-100 text-red-800'
					: 'bg-neutral-100 text-neutral-600';
</script>

<main class="mx-auto max-w-4xl px-5 py-10">
	<header class="mb-6">
		<h1 class="text-lg font-semibold tracking-tight">jreast</h1>
		<p class="mt-1 text-sm text-neutral-500">
			乗り換え案内・運行情報・走行位置。<span class="text-neutral-400">経路は Yahoo!乗換案内、運行情報と走行位置は doko-train.jp の公開データ。</span>
		</p>
	</header>

	<nav class="mb-6 flex gap-1 border-b border-neutral-200">
		{#each [['route', '乗り換え案内'], ['status', '運行情報'], ['position', '走行位置']] as [key, label] (key)}
			<button
				type="button"
				onclick={() => selectTab(key as Tab)}
				class="-mb-px border-b-2 px-4 py-2 text-sm {tab === key
					? 'border-neutral-900 text-neutral-900'
					: 'border-transparent text-neutral-500 hover:text-neutral-800'}"
			>
				{label}
			</button>
		{/each}
	</nav>

	{#if tab === 'route'}
		<form onsubmit={searchRoute} class="mb-6 flex flex-wrap items-end gap-3">
			<label class="flex-1 min-w-40">
				<span class="mb-1 block text-xs text-neutral-500">出発</span>
				<input
					bind:value={from}
					class="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
					placeholder="東京"
				/>
			</label>
			<label class="flex-1 min-w-40">
				<span class="mb-1 block text-xs text-neutral-500">到着</span>
				<input
					bind:value={to}
					class="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
					placeholder="新宿"
				/>
			</label>
			<button
				type="submit"
				disabled={routeLoading}
				class="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
			>
				{routeLoading ? '検索中…' : '検索'}
			</button>
		</form>

		{#if routeError}
			<p class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{routeError}</p>
		{/if}

		<ul class="space-y-3">
			{#each routes as r (r.index)}
				<li class="rounded-lg border border-neutral-200 p-4">
					<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
						<span class="text-sm font-medium">ルート {r.index}</span>
						<span class="font-mono text-sm">{r.depart} 発 → {r.arrive} 着</span>
						<span class="text-sm text-neutral-600">{r.durationMin}分</span>
						<span class="text-sm text-neutral-600">乗換 {r.transfers}回</span>
						<span class="text-sm text-neutral-600">{r.fare.toLocaleString()}円</span>
						<span class="text-xs text-neutral-400">{r.distanceKm}km</span>
					</div>
					{#if r.lines.length}
						<p class="mt-2 text-xs text-neutral-500">{r.lines.join(' → ')}</p>
					{/if}
				</li>
			{:else}
				{#if !routeLoading}
					<p class="text-sm text-neutral-400">条件を入れて検索してください。</p>
				{/if}
			{/each}
		</ul>
	{/if}

	{#if tab === 'status'}
		{#if statusLoading}
			<p class="text-sm text-neutral-500">読み込み中…</p>
		{:else}
			<div class="grid gap-2 sm:grid-cols-2">
				{#each statuses as s (s.lineId)}
					<div class="flex items-center justify-between rounded-md border border-neutral-200 px-3 py-2">
						<span class="text-sm">{s.name}</span>
						<span class="rounded px-2 py-0.5 text-xs {badge(s.status)}">
							{s.status}{s.delayMinutes ? ` 最大${s.delayMinutes}分` : ''}
						</span>
					</div>
				{:else}
					<p class="text-sm text-neutral-400">データがありません。</p>
				{/each}
			</div>
		{/if}
	{/if}

	{#if tab === 'position'}
		<div class="mb-4 flex flex-wrap items-end gap-3">
			<label class="flex-1 min-w-56">
				<span class="mb-1 block text-xs text-neutral-500">路線</span>
				<select
					bind:value={lineId}
					class="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
				>
					<option value="">選択してください</option>
					{#each lineList as l (l.dokotrainId)}
						<option value={l.dokotrainId}>{l.dokotrainName}</option>
					{/each}
				</select>
			</label>
			<button
				type="button"
				onclick={loadPositions}
				disabled={!lineId || posLoading}
				class="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
			>
				{posLoading ? '取得中…' : '現在位置'}
			</button>
		</div>

		{#if posLine}
			<p class="mb-2 text-xs text-neutral-500">{posLine} ・ {posAt} 時点 ・ {positions.length} 本</p>
		{/if}

		<ul class="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
			{#each positions as p (p.trainId + p.at)}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
					<span class="w-16 font-mono text-neutral-700">{p.trainId}</span>
					<span class="text-neutral-500">{p.from} → {p.dest}</span>
					<span class="ml-auto">
						{#if p.state === 'stopped'}
							<span class="rounded bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700">{p.at} 停車中</span>
						{:else}
							<span class="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
								{p.at} → {p.next} 走行中
							</span>
						{/if}
					</span>
				</li>
			{:else}
				{#if !posLoading}
					<p class="px-3 py-4 text-sm text-neutral-400">路線を選んで取得してください。</p>
				{/if}
			{/each}
		</ul>
	{/if}
</main>
