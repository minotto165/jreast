<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import StationInput from '#lib/StationInput.svelte';
	import { lineIconSrc } from '#lib/lineicon';
	import {
		fareOf,
		fmtDuration,
		isWalk,
		lineDelay,
		lineTimes,
		onTimeOf,
		routeDelay,
		routeTone,
		summarize,
		timeTone,
		yen
	} from '#lib/route';
	import { kindLabel, kindOf, rank, type Mode } from '#lib/rank';
	import type { Point, Route, Station, TripDetailView } from '#lib/types';

	const pad = (n: number) => String(n).padStart(2, '0');
	const WD = ['日', '月', '火', '水', '木', '金', '土'];

	/** JST の壁時計（サーバー・端末の TZ に依存させない） */
	function jstWallClock() {
		const d = new Date(Date.now() + 9 * 3600_000);
		d.setUTCMinutes(Math.ceil((d.getUTCMinutes() + 1) / 5) * 5, 0, 0);
		return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(
			d.getUTCHours()
		)}:${pad(d.getUTCMinutes())}`;
	}

	/**
	 * 列車の現在位置チップ。
	 * リアルタイム検索で `trip`（tripDetail の currentLocation）が付いた line にだけ出す。
	 * 駅に在線＝「○○に到着済み」、駅間走行中＝「○○〜△△間」。
	 */
	function arrivedLabel(line: Route['lines'][number]): string | null {
		const t = line.trip;
		if (!t?.station || isWalk(line)) return null;
		return t.between ? `${t.station}〜${t.to ?? ''}間` : `${t.station}に到着済み`;
	}

	function dateLabel(raw: string) {
		const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
		if (!m) return '';
		const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
		return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日(${WD[d.getUTCDay()]})`;
	}

	const ridesOf = (route: Route) =>
		route.lines.map((line, index) => ({ line, index })).filter(({ line }) => !isWalk(line));

	function stationNameFor(route: Route, index: number, side: 'from' | 'to') {
		// viaList は目的地を含まないため、境界は line.to.name を使う
		if (side === 'from') {
			if (index <= 0) return (searchedFrom ?? from)?.stationName ?? '';
			const prev = route.lines[index - 1];
			return prev?.to?.name || prev?.viaList.at(-1)?.name || '';
		}
		if (index >= route.lines.length - 1) return (searchedTo ?? to)?.stationName ?? '';
		const line = route.lines[index];
		return line?.to?.name || line?.viaList.at(-1)?.name || '';
	}

	function legsOf(route: Route) {
		return ridesOf(route).map(({ line, index }) => ({
			color: line.color ?? '#8b939b',
			minutes: Math.max(Number(line.timeOnBoard) || 1, 1),
			transfer: stationNameFor(route, index, 'to'),
			iconName: line.iconName,
			railKind: line.railKind
		}));
	}

	type DetailLeg =
		| { kind: 'walk'; minutes: number | null; from: string; to: string }
		| {
				kind: 'ride';
				line: Route['lines'][number];
				from: string;
				to: string;
				depart: string | null;
				arrive: string | null;
			};

	/** 詳細画面用に、徒歩を含めて区間を平坦化する */
	function detailLegs(route: Route): DetailLeg[] {
		return route.lines.map((line, index): DetailLeg => {
			const fromName = stationNameFor(route, index, 'from');
			const toName = stationNameFor(route, index, 'to');
			if (isWalk(line)) {
				return { kind: 'walk', minutes: Number(line.timeOnBoard) || null, from: fromName, to: toName };
			}
			const times = lineTimes(route, index);
			return {
				kind: 'ride',
				line,
				from: fromName,
				to: toName,
				depart: times.depart,
				arrive: times.arrive
			};
		});
	}

	/** 「13:55」形式どうしの差（分）。日跨ぎは24時間で補正 */
	function minutesBetween(a: string | null, b: string | null): number | null {
		if (!a || !b) return null;
		const [ah, am] = a.split(':').map(Number);
		const [bh, bm] = b.split(':').map(Number);
		let d = bh * 60 + bm - (ah * 60 + am);
		if (d < 0) d += 24 * 60;
		return d;
	}

	let from = $state<Station | null>({ valStationId: '22751', stationName: '新橋' });
	let to = $state<Station | null>({ valStationId: '22976', stationName: '町田' });
	let when = $state('');
	let mode = $state<'search' | 'results' | 'detail'>('search');
	// 到着が同じ経路の並べ方（早＝出発が早い / 遅＝出発が遅い / 楽＝空いている / 安＝料金）
	let sortMode = $state<Mode>('early');
	let jrOnly = $state(false);
	// リアルタイム検索（遅延を反映）。既定はオン
	let realtime = $state(true);
	// サーバーが返すリアルタイム情報の更新時刻（HH:mm）
	let realtimeAt = $state<string | null>(null);
	let showWhen = $state(false);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let routes = $state<Route[]>([]);
	// 最短到着より遅い便（バスなど）。一覧の後ろに並べる
	let others = $state<Route[]>([]);
	let detail = $state<Route | null>(null);
	let toast = $state('');

	let searchedFrom = $state<Station | null>(null);
	let searchedTo = $state<Station | null>(null);
	let searchedWhen = $state('');
	// 縦軸（時刻）のズーム倍率
	let chartZoom = $state(1);
	const ZOOM_MIN = 0.6;
	const ZOOM_MAX = 4;
	const ZOOM_STEP = 0.3;

	/** 経路詳細の途中停車駅の開閉（line index がキー） */
	let openStops = $state<Record<number, boolean>>({});

	function toggleStops(i: number) {
		openStops = { ...openStops, [i]: !openStops[i] };
	}

	/** 経路検索レスポンスの engineVersion（走行位置の取得に必要） */
	let engineVersion = $state<string | null>(null);

	/** 走行位置シート */
	let tripLine = $state<Route['lines'][number] | null>(null);
	let tripView = $state<TripDetailView | null>(null);
	let tripLoading = $state(false);
	let tripError = $state<string | null>(null);

	async function openTrip(line: Route['lines'][number]) {
		if (!line.tripCode || !engineVersion) return;
		tripLine = line;
		tripView = null;
		tripError = null;
		tripLoading = true;
		try {
			const qs = new URLSearchParams({
				tripCode: line.tripCode,
				engineVersion,
				fromCode: line.from.code,
				toCode: line.to.code
			});
			const res = await fetch(`/api/trip?${qs}`, { signal: AbortSignal.timeout(15_000) });
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			tripView = data as TripDetailView;
		} catch (err) {
			tripError = String(err);
		} finally {
			tripLoading = false;
		}
	}

	function closeTrip() {
		tripLine = null;
		tripView = null;
		tripError = null;
	}

	let searchAbort: AbortController | undefined;
	let toastTimer: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		// 既定は現在時刻（JST、5分切り上げ）
		when = jstWallClock();
	});

	onDestroy(() => {
		searchAbort?.abort();
		clearTimeout(toastTimer);
	});

	function swap() {
		const tmp = from;
		from = to;
		to = tmp;
	}

	const keepJr = (list: Route[]) =>
		list.filter((r) => r.lines.filter((l) => !isWalk(l)).every((l) => l.railKind === 'JR'));

	/** 遅れ=赤 / 定刻=緑 / 情報なし=通常 */
	const toneClass = (p: Point | null | undefined) => {
		const t = timeTone(p);
		return t === 'delay' ? 'text-danger' : t === 'ontime' ? 'text-jre' : '';
	};

	// 「2026-12-12T17:29:07+09:00」→「17:29」
	const realtimeLabel = $derived(
		(realtimeAt ?? '').match(/T(\d{2}:\d{2})/)?.[1] ?? null
	);

	const filtered = $derived(jrOnly ? keepJr(routes) : routes);
	const filteredOthers = $derived(jrOnly ? keepJr(others) : others);

	// 最短到着の候補をモード順、そのあとに残りを到着順で並べる
	const sorted = $derived([...rank(filtered, sortMode), ...filteredOthers]);

	const best = $derived.by(() => {
		const fares = filtered.map(fareOf).filter((f): f is number => f != null);
		const durations = filtered.map((r) => summarize(r).duration).filter((d): d is number => d != null);
		const transfers = filtered.map((r) => summarize(r).transfers);
		return {
			duration: durations.length ? Math.min(...durations) : Infinity,
			transfers: transfers.length ? Math.min(...transfers) : Infinity,
			fare: fares.length ? Math.min(...fares) : Infinity
		};
	});

	const tagColor: Record<string, string> = { 早: '#2f9e6b', 楽: '#2f7fa8', 安: '#d99a2b' };

	const COL_W = 80;
	// 列の左右余白（ピル幅は COL_W - 2 * COL_PAD_X）
	const COL_PAD_X = 4;
	// ピル内側の上下余白。レールの端はこの内側に収まる
	const PILL_PAD_Y = 12;
	// ピル内側の余白(PILL_PAD_Y)と角丸半径(64px/2=32px)、レールのキャップ半径(5px)
	const PILL_RADIUS = 32;
	const RAIL_CAP_R = 5;
	const RAIL_INSET = PILL_RADIUS - PILL_PAD_Y - RAIL_CAP_R;
	// 乗換ラベル（約10px）の上下に丸キャップを見せるための余白
	const TRANSFER_GAP = 9;
	// ピルを描く領域（プロット）の高さ。ズームしてもこの高さ×chartZoomで固定
	const CHART_H = 380;
	// プロット内側の上下余白
	const PLOT_PAD_TOP = 12;
	const PLOT_PAD_BOTTOM = 12;
	// ピル下に置く到着時刻・運賃・タグのための固定ぶん
	const LABEL_BOTTOM_H = 64;
	// 各色レールの最少長。乗換で短い区間が入っても線が潰れないようにする
	const MIN_RAIL = 60;
	// ピルの外枠だけを上下に広げる量（中の線は時刻どおりの位置のまま）
	const PILL_EXT = 5;
	// 出発時刻ラベルの高さと、ピルとの間隔（プロット内に確保する）
	const LABEL_TOP_H = 18;
	const LABEL_GAP = 6;
	// プロット内で実際に時刻を割り付ける高さ（等倍時）。
	// 出発時刻ラベルのぶんは固定で差し引く
	const PLOT_USABLE = CHART_H - PLOT_PAD_TOP - PLOT_PAD_BOTTOM - LABEL_TOP_H - LABEL_GAP;

	// ピル内の区間レイアウトを決める唯一の関数。
	// 下限（MIN_RAIL）が入るなら確保して余りを時間比で配る。
	// 入らないときは誰かひとつを犠牲にせず、全区間を同じ比率で縮める。
	function layoutLegs(minutes: number[], boxH: number) {
		const n = minutes.length;
		if (!n) return [];
		const topInset = (i: number) => (i === 0 ? RAIL_INSET : TRANSFER_GAP);
		const bottomInset = (i: number) => (i === n - 1 ? RAIL_INSET : TRANSFER_GAP);
		const avail = Math.max(boxH - PILL_PAD_Y * 2, 0);
		const mins = minutes.map((_, i) => MIN_RAIL + topInset(i) + bottomInset(i));
		const sumMin = mins.reduce((a, b) => a + b, 0);
		let hs: number[];
		if (sumMin > avail) {
			// 下限すら入らない: 全員を同じ比率で縮める（長い区間ほど多く削られる）
			const f = avail / sumMin;
			hs = mins.map((m) => m * f);
		} else {
			// 下限を満たしつつ、余りを時間比で配る
			hs = new Array<number>(n).fill(0);
			const locked = new Array<boolean>(n).fill(false);
			let lockedH = 0;
			let freeMin = minutes.reduce((a, b) => a + b, 0);
			for (let iter = 0; iter <= n; iter++) {
				let changed = false;
				const rest = avail - lockedH;
				for (let i = 0; i < n; i++) {
					if (locked[i]) continue;
					const h = freeMin > 0 ? (minutes[i] / freeMin) * rest : rest;
					if (h < mins[i] - 0.5) {
						locked[i] = true;
						hs[i] = mins[i];
						lockedH += mins[i];
						freeMin -= minutes[i];
						changed = true;
					}
				}
				if (!changed) break;
			}
			const rest = avail - lockedH;
			for (let i = 0; i < n; i++) {
				if (!locked[i]) hs[i] = freeMin > 0 ? (minutes[i] / freeMin) * rest : 0;
			}
		}
		return hs.map((h, i) => {
			const top = topInset(i);
			const bottom = bottomInset(i);
			// ロゴはレールの端（丸キャップの中心）か、区間の中点に置く
			const logoTop =
				i === 0 ? top + RAIL_CAP_R : i === n - 1 ? h - bottom - RAIL_CAP_R : h / 2;
			return {
				height: h,
				railTop: top,
				railHeight: Math.max(2, h - top - bottom),
				logoTop
			};
		});
	}

	// 全区間が MIN_RAIL を確保できる最小ズーム。ここより下には縮められない。
	const minZoom = $derived.by(() => {
		const items = sorted
			.map((r) => {
				const s = summarize(r);
				return { s, n: legsOf(r).length, ...spanOf(s) };
			})
			.filter((x) => x.s.depart && x.s.arrive && x.n > 0);
		if (!items.length) return ZOOM_MIN;
		const t0 = Math.min(...items.map((x) => x.dep));
		const t1 = Math.max(...items.map((x) => x.arr));
		const span = Math.max(t1 - t0, 1);
		let need = ZOOM_MIN;
		for (const { s, n, dep, arr } of items) {
			const dur = Math.max(arr - dep, 1);
			// その区間数で下限を満たすのに必要なピル高さ → 必要ズーム
			const boxNeed = n * MIN_RAIL + 2 * RAIL_INSET + 2 * (n - 1) * TRANSFER_GAP + 2 * PILL_PAD_Y;
			need = Math.max(need, (boxNeed * span) / (dur * PLOT_USABLE));
		}
		// 境界で下限がわずかに欠けないよう切り上げる
		return Math.min(ZOOM_MAX, Math.ceil(need * 100) / 100);
	});

	// 日付をまたぐ経路（到着が翌日）は到着を+24hして単調にする
	const spanOf = (s: ReturnType<typeof summarize>) => {
		const dep = toMin(s.depart ?? '0:00');
		let arr = toMin(s.arrive ?? '0:00');
		if (arr < dep) arr += 24 * 60;
		return { dep, arr };
	};

	const chart = $derived.by(() => {
		const items: { route: Route; s: ReturnType<typeof summarize>; dep: number; arr: number }[] = [];
		for (const route of sorted) {
			const s = summarize(route);
			if (!s.depart || !s.arrive) continue;
			const { dep, arr } = spanOf(s);
			items.push({ route, s, dep, arr });
		}
		if (!items.length) return null;
		const t0 = Math.min(...items.map((x) => x.dep));
		const t1 = Math.max(...items.map((x) => x.arr));
		// ピルを描く領域は高さ固定。内側の余白を除いた範囲に時刻を割り付ける
		const plotH = CHART_H * chartZoom;
		const scale = PLOT_USABLE * chartZoom / Math.max(t1 - t0, 1);
		const cols = items.map((x, i) => {
			const legs = legsOf(x.route);
			// ピルの高さは時刻差そのもの（伸ばさない）
			const height = (x.arr - x.dep) * scale;
			return {
				...x,
				legs,
				left: i * COL_W,
				// プロット内での位置（出発時刻ラベルのぶんを上に空ける）
				top: PLOT_PAD_TOP + LABEL_TOP_H + LABEL_GAP + (x.dep - t0) * scale,
				height,
				legLayouts: layoutLegs(
					legs.map((l) => l.minutes),
					height
				)
			};
		});
		return {
			cols,
			plotH,
			// プロット + 最後のピルの下に出る到着・運賃・タグのぶん
			height: plotH + LABEL_BOTTOM_H - PLOT_PAD_BOTTOM
		};
	});

	const zoomTo = (v: number) => {
		const lo = Math.max(ZOOM_MIN, minZoom);
		chartZoom = Math.min(ZOOM_MAX, Math.max(lo, Math.round(v * 100) / 100));
	};

	const zoomIn = () => zoomTo(chartZoom + ZOOM_STEP);
	const zoomOut = () => zoomTo(chartZoom - ZOOM_STEP);
	const resetZoom = () => zoomTo(1);

	// ピンチズーム（2本指）。ネイティブのページズームは touch-action で止める。
	let chartEl = $state<HTMLElement | undefined>();
	let canvasEl = $state<HTMLElement | undefined>();
	const pointerPos = new Map<number, { x: number; y: number }>();
	let pinch: { d0: number; z0: number; contentY: number; focalY: number } | null = null;
	let suppressClickUntil = 0;

	function pinchPoints() {
		return [...pointerPos.entries()].slice(0, 2).map(([, p]) => p);
	}

	function onPointerDown(e: PointerEvent) {
		if (pointerPos.size >= 2) return;
		pointerPos.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointerPos.size === 2) {
			const [a, b] = pinchPoints();
			const focalY = (a.y + b.y) / 2;
			const top = canvasEl?.getBoundingClientRect().top ?? 0;
			pinch = {
				d0: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
				z0: chartZoom,
				// 指の位置にあるコンテンツ座標（キャンバス基準）
				contentY: focalY - top + (canvasEl?.scrollTop ?? 0),
				focalY
			};
		}
	}

	function onPointerMove(e: PointerEvent) {
		if (!pointerPos.has(e.pointerId)) return;
		pointerPos.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (!pinch || pointerPos.size < 2) return;
		const [a, b] = pinchPoints();
		const d = Math.hypot(a.x - b.x, a.y - b.y);
		if (d < 1) return;
		const before = chartZoom;
		zoomTo(pinch.z0 * (d / pinch.d0));
		if (chartZoom === before) return;
		// 指の間の位置が動かないようにキャンバスのスクロールを合わせる
		const ratio = chartZoom / pinch.z0;
		const focalOffset = pinch.contentY * ratio;
		const focalY = pinch.focalY;
		requestAnimationFrame(() => {
			if (!canvasEl) return;
			const top = canvasEl.getBoundingClientRect().top;
			canvasEl.scrollTop = focalOffset - (focalY - top);
		});
	}

	function onPointerUp(e: PointerEvent) {
		const wasPinching = pointerPos.size >= 2;
		pointerPos.delete(e.pointerId);
		if (pointerPos.size < 2) pinch = null;
		if (wasPinching) suppressClickUntil = Date.now() + 400;
	}

	const toMin = (t: string) => {
		const [h, m] = t.split(':').map(Number);
		return h * 60 + m;
	};

	function tagsFor(route: Route) {
		const s = summarize(route);
		return [
			s.duration != null && s.duration === best.duration ? '早' : '',
			s.transfers === best.transfers ? '楽' : '',
			s.fare != null && s.fare === best.fare ? '安' : ''
		].filter(Boolean);
	}

	async function search(event?: SubmitEvent) {
		event?.preventDefault();
		if (loading) return;
		if (!from || !to) {
			error = '出発駅と到着駅を選んでください';
			return;
		}
		if (from.valStationId === to.valStationId) {
			error = '出発駅と到着駅が同じです';
			return;
		}

		const m = when.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
		if (!m) {
			error = '出発日時を指定してください';
			return;
		}
		const [, y, mo, d, hh, mi] = m;
		const qs = new URLSearchParams({
			from: from.valStationId,
			to: to.valStationId,
			fromName: from.stationName,
			toName: to.stationName,
			fromType: from.kind ?? 'station',
			toType: to.kind ?? 'station',
			date: `${y}${mo}${d}`,
			time: `${hh}${mi}`,
			realtime: realtime ? '1' : '0'
		});

		searchAbort?.abort();
		searchAbort = new AbortController();
		loading = true;
		error = null;
		routes = [];
		others = [];
		realtimeAt = null;
		try {
			const res = await fetch(`/api/routes?${qs}`, {
				signal: AbortSignal.any([searchAbort.signal, AbortSignal.timeout(30_000)])
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			routes = data.routes ?? [];
			others = data.others ?? [];
			realtimeAt = data.realtimeUpdatedTime ?? null;
			engineVersion = data.engineVersion ?? null;
			chartZoom = Math.min(ZOOM_MAX, Math.max(1, minZoom));
			searchedFrom = from;
			searchedTo = to;
			searchedWhen = when;
			mode = 'results';
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			error = String(err);
		} finally {
			loading = false;
		}
	}

	function openDetail(route: Route) {
		if (Date.now() < suppressClickUntil) return;
		detail = route;
		openStops = {};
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
			}
		} catch {
			toast = '共有できませんでした';
		}
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => (toast = ''), 1800);
	}

	// 「遅」（出発が遅い順）は「早」の逆順になるだけで情報が増えないため非表示
	const tabs: { key: Mode; label: string }[] = [
		{ key: 'early', label: '早' },
		{ key: 'comfort', label: '楽' },
		{ key: 'cheap', label: '安' }
	];

	function timeOfWhen(raw: string) {
		return raw.split('T')[1] ?? '';
	}

	const chevron = 'M9 6l6 6-6 6';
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

		<form onsubmit={search} class="mt-4 flex flex-col gap-3">
			<!-- 経路入力 -->
			<div class="relative rounded-2xl border border-line/70 bg-surface">
				<div class="flex items-center gap-3 px-4 py-2">
					<span class="w-8 shrink-0 text-[11px] font-semibold text-muted">から</span>
					<div class="min-w-0 flex-1 pr-11">
						<StationInput variant="hero" placeholder="駅名" bind:value={from} />
					</div>
				</div>
				<div class="mx-4 h-px bg-white/[0.06]"></div>
				<div class="flex items-center gap-3 px-4 py-2">
					<span class="w-8 shrink-0 text-[11px] font-semibold text-muted">まで</span>
					<div class="min-w-0 flex-1 pr-11">
						<StationInput variant="hero" placeholder="駅名" bind:value={to} />
					</div>
				</div>
				<button
					type="button"
					onclick={swap}
					aria-label="出発と到着を入れ替え"
					class="absolute right-3 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-white/[0.06] bg-surface-2 text-muted transition active:scale-95 hover:text-ink"
				>
					<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.2">
						<path
							d="M7 4v13m0 0-3-3m3 3 3-3M17 20V7m0 0-3 3m3-3 3 3"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</button>
			</div>

			{#if showWhen}
				<input
					type="datetime-local"
					aria-label="出発日時"
					bind:value={when}
					class="w-full rounded-xl border border-line bg-surface px-4 py-3 text-[14px] font-semibold text-jre outline-none focus:border-jre/60"
				/>
			{/if}

			<div class="grid grid-cols-3 gap-2">
				<button
					type="button"
					aria-pressed={showWhen}
					onclick={() => (showWhen = !showWhen)}
					class="rounded-xl bg-surface px-3 py-2.5 text-[12px] font-semibold tabular-nums transition {showWhen
						? 'text-jre'
						: 'text-muted'}"
				>
					{timeOfWhen(when) || '—'} 出発
				</button>
				<button
					type="button"
					aria-pressed={jrOnly}
					onclick={() => (jrOnly = !jrOnly)}
					class="rounded-xl bg-surface px-3 py-2.5 text-[12px] font-semibold transition {jrOnly
						? 'text-jre'
						: 'text-muted'}"
				>
					JRのみ
				</button>
				<button
					type="button"
					aria-pressed={realtime}
					onclick={() => (realtime = !realtime)}
					class="flex items-center justify-center gap-1 rounded-xl bg-surface px-2 py-2.5 text-[12px] font-semibold transition {realtime
						? 'text-jre'
						: 'text-muted'}"
				>
					<span
						class="inline-block size-1.5 rounded-full {realtime ? 'bg-jre' : 'bg-muted/50'}"
					></span>
					リアルタイム
				</button>
			</div>

			<button
				type="submit"
				disabled={loading}
				class="mt-1 w-full rounded-xl bg-jre py-3.5 text-[15px] font-bold tracking-wide text-white transition active:scale-[0.99] disabled:opacity-60"
			>
				{loading ? '検索中…' : '経路検索'}
			</button>

			{#if error}
				<p class="text-center text-[12px] text-danger">{error}</p>
			{/if}
		</form>
	</main>
{:else if mode === 'results'}
	<main class="mx-auto flex h-[calc(100dvh-80px)] max-w-2xl flex-col overflow-hidden">
		<header class="shrink-0 px-5 pt-2">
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
						{#if realtime && realtimeLabel}<span class="text-jre/80">・{realtimeLabel}時点</span>{/if}
					</p>
				</div>
				<span></span>
			</div>

			<div class="mt-3 flex border-b border-white/[0.06]">
				{#each tabs as tab (tab.key)}
					<button
						type="button"
						onclick={() => (sortMode = tab.key)}
						class="relative flex-1 pb-2.5 pt-1 text-[13px] font-semibold transition-colors {sortMode ===
						tab.key
							? 'text-jre'
							: 'text-muted'}"
					>
						{tab.label}
						{#if sortMode === tab.key}
							<span class="absolute inset-x-5 -bottom-px h-0.5 rounded-full bg-jre"></span>
						{/if}
					</button>
				{/each}
			</div>
		</header>

		{#if !sorted.length}
			<p class="px-5 py-16 text-center text-[13px] text-muted">
				{jrOnly
					? 'JR のみの条件に合う経路がありません。フィルターを解除してください。'
					: '経路が見つかりませんでした。'}
			</p>
		{:else if !chart}
			<p class="px-5 py-16 text-center text-[13px] text-muted">
				経路はありますが、時刻情報を取得できませんでした。
			</p>
		{:else}
			<div
				bind:this={canvasEl}
				class="no-scrollbar min-h-0 flex-1 overflow-auto overscroll-contain p-3"
				role="group"
				aria-label="経路チャート"
				style="touch-action: pan-x pan-y"
				onpointerdown={onPointerDown}
				onpointermove={onPointerMove}
				onpointerup={onPointerUp}
				onpointercancel={onPointerUp}
			>
				<div
					bind:this={chartEl}
					class="relative mx-auto"
					style="height:{chart.height}px; width:{chart.cols.length * COL_W}px"
				>
					{#each chart.cols as col (col.left)}
						{@const legs = col.legs}
						<div
							class="absolute"
							style="left:{col.left}px; top:0; width:{COL_W}px; height:{chart.plotH}px"
						>
							<!-- 出発時刻はピルの真上に置く（時刻位置に追従させる） -->
							<div
								class="absolute inset-x-0 flex justify-center"
								style="top:{col.top - LABEL_TOP_H - LABEL_GAP}px; height:{LABEL_TOP_H}px"
							>
								<span
									class="font-mono text-[13px] font-bold leading-none tabular-nums {routeTone(
										col.route,
										'from'
									) === 'delay'
										? 'text-danger'
										: routeTone(col.route, 'from') === 'ontime'
											? 'text-jre'
											: ''}"
								>
									{col.s.depart}
								</span>
							</div>

							<div
								class="absolute"
								style="left:{COL_PAD_X}px; right:{COL_PAD_X}px; top:{col.top}px; height:{col.height}px"
							>
							<button
								type="button"
								onclick={() => openDetail(col.route)}
								aria-label="{col.s.depart}発 {col.s.arrive}着 {fmtDuration(col.s.duration)} {yen(col.s.fare)} 詳細を表示"
								class="relative block w-full text-left transition active:scale-[0.99]"
								style="height:{col.height}px"
							>
								<span
									class="absolute inset-x-0 rounded-full bg-surface-2"
									style="top:-{PILL_EXT}px; bottom:{legs.length === 1 ? 0 : -PILL_EXT}px"
								></span>
								<span
									class="absolute inset-x-0 flex flex-col items-center"
									style="top:{PILL_PAD_Y}px; bottom:{PILL_PAD_Y}px"
								>
									{#each legs as leg, li (li)}
										{@const lay = col.legLayouts[li]}
										<span
											class="relative flex w-full flex-col items-center"
											style="height:{lay.height}px"
										>
											<span
												class="absolute left-1/2 w-2.5 -translate-x-1/2 rounded-full"
												style="background:{leg.color}; top:{lay.railTop}px; height:{lay.railHeight}px"
											></span>
											<!-- 路線ロゴ: 上下端の区間はレールの端、中間は中点 -->
											<img
												src={lineIconSrc(leg.iconName, leg.railKind)}
												alt=""
												class="absolute left-1/2 z-10 h-8 w-8 -translate-x-1/2 -translate-y-1/2 object-contain"
												style="top:{lay.logoTop}px"
											/>

											{#if li < legs.length - 1}
												<!-- 乗換駅は区間の境界（線と線の間）に置く -->
												<span
													class="absolute bottom-0 left-1/2 z-10 max-w-[64px] -translate-x-1/2 translate-y-1/2 truncate rounded bg-surface-2 px-1 text-center text-[8px] font-semibold leading-tight text-ink"
												>
													{leg.transfer}
												</span>
											{/if}
										</span>
									{/each}
								</span>
							</button>

							<p
								class="mt-2.5 text-center font-mono text-[15px] font-bold leading-none tabular-nums {routeTone(
									col.route,
									'to'
								) === 'delay'
									? 'text-danger'
									: routeTone(col.route, 'to') === 'ontime'
										? 'text-jre'
										: ''}"
							>
								{col.s.arrive}
							</p>
							<p class="mt-1 text-center text-[10px] leading-tight text-muted">
								{yen(col.s.fare)}
								<span class="text-muted">· {fmtDuration(col.s.duration)}</span>
							</p>
							<div class="mt-1 flex flex-wrap justify-center gap-1">
								{#if routeDelay(col.route) > 0}
									<span
										class="rounded-full bg-warn px-1.5 py-0.5 text-[9px] font-bold leading-none text-black"
									>
										+{routeDelay(col.route)}分
									</span>
								{/if}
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
						</div>
					{/each}
				</div>
			</div>
			<p class="shrink-0 px-5 pb-3 pt-1 text-[11px] leading-snug text-muted">
				縦軸は時刻。経路をタップすると詳細を表示します。
			</p>
			<div
				class="fixed bottom-24 right-4 z-20 flex flex-col items-center gap-1 rounded-full border border-line bg-surface-2/95 p-1.5 shadow-lg shadow-black/40 backdrop-blur"
			>
				<button
					type="button"
					onclick={zoomIn}
					disabled={chartZoom >= ZOOM_MAX}
					aria-label="縦軸を拡大"
					class="grid size-9 place-items-center rounded-full bg-jre text-white transition active:scale-95 disabled:opacity-40"
				>
					<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M12 5v14M5 12h14" stroke-linecap="round" />
					</svg>
				</button>
				<button
					type="button"
					onclick={resetZoom}
					aria-label="縦軸を等倍に戻す"
					class="min-w-9 rounded-full px-1 font-mono text-[9px] font-semibold tabular-nums text-muted transition active:scale-95 hover:text-ink"
				>
					{Math.round(chartZoom * 100)}%
				</button>
				<button
					type="button"
					onclick={zoomOut}
					disabled={chartZoom <= Math.max(ZOOM_MIN, minZoom)}
					aria-label="縦軸を縮小"
					class="grid size-9 place-items-center rounded-full border border-line bg-surface text-ink transition active:scale-95 disabled:opacity-40"
				>
					<svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M5 12h14" stroke-linecap="round" />
					</svg>
				</button>
			</div>
		{/if}
	</main>
{:else if mode === 'detail' && detail}
	{@const s = summarize(detail)}
	{@const tags = tagsFor(detail)}
	{@const legs = detailLegs(detail)}
	{@const fromName = (searchedFrom ?? from)?.stationName ?? ''}
	{@const toName = (searchedTo ?? to)?.stationName ?? ''}
	<main class="mx-auto max-w-2xl px-4 pb-8">
		<header class="relative flex items-center gap-2 py-2.5">
			<button
				type="button"
				onclick={() => (mode = 'results')}
				aria-label="経路一覧に戻る"
				class="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M15 5l-7 7 7 7" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<div class="min-w-0 flex-1 text-center">
				<p class="truncate text-[14px] font-bold leading-tight">{fromName} → {toName}</p>
				<p class="mt-0.5 text-[10px] text-muted">{dateLabel(searchedWhen)}</p>
			</div>
			<button
				type="button"
				onclick={share}
				aria-label="共有"
				class="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="1.8">
					<path d="M12 3v12M12 3 8 7m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
		</header>

		{#if toast}
			<p class="mb-2 text-center text-[11px] text-jre">{toast}</p>
		{/if}

		<section class="mt-1 rounded-2xl border border-line/60 bg-surface px-4 py-4">
			<div class="flex items-end gap-3">
				<div class="min-w-0">
					<p
						class="font-mono text-[26px] font-bold leading-none tabular-nums {routeTone(detail, 'from') ===
						'delay'
							? 'text-danger'
							: routeTone(detail, 'from') === 'ontime'
								? 'text-jre'
								: ''}"
					>
						{s.depart ?? '—'}
					</p>
					<p class="mt-1.5 truncate text-[12px] font-semibold text-ink">{fromName}</p>
				</div>
				<div class="flex-1 pb-1">
					<p class="text-center text-[11px] font-semibold text-jre">
						{fmtDuration(s.duration)}
						{#if routeDelay(detail) > 0}
							<span class="ml-1 rounded bg-warn/20 px-1 py-px text-[9px] font-bold text-warn">
								+{routeDelay(detail)}分
							</span>
						{/if}
					</p>
					<div class="mt-1.5 flex items-center gap-1">
						<span class="h-px flex-1 bg-white/10"></span>
						<span class="grid size-4 shrink-0 place-items-center rounded-full bg-jre/15 text-jre">
							<svg viewBox="0 0 24 24" class="size-2.5" fill="none" stroke="currentColor" stroke-width="3">
								<path d={chevron} stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						</span>
						<span class="h-px flex-1 bg-white/10"></span>
					</div>
					<p class="mt-1.5 text-center text-[10px] text-muted">乗換 {s.transfers}回</p>
				</div>
				<div class="min-w-0 text-right">
					<p
						class="font-mono text-[26px] font-bold leading-none tabular-nums {routeTone(detail, 'to') ===
						'delay'
							? 'text-danger'
							: routeTone(detail, 'to') === 'ontime'
								? 'text-jre'
								: ''}"
					>
						{s.arrive ?? '—'}
					</p>
					<p class="mt-1.5 truncate text-[12px] font-semibold text-ink">{toName}</p>
				</div>
			</div>

			<div class="mt-3.5 flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
				<span class="font-mono text-[13px] font-bold tabular-nums">{yen(s.fare)}</span>
				<div class="flex gap-1">
					{#each tags as tag (tag)}
						<span
							class="rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none text-white"
							style="background:{tagColor[tag]}"
						>
							{tag}
						</span>
					{/each}
				</div>
				<button
					type="button"
					onclick={() => (mode = 'search')}
					class="ml-auto rounded-lg border border-line px-2.5 py-1 text-[10px] text-muted transition hover:text-ink"
				>
					時刻を変更
				</button>
			</div>
		</section>

		<ol class="mt-3">
			{#each legs as leg, i (i)}
				{@const prev = i > 0 ? legs[i - 1] : null}
				{@const wait =
					prev?.kind === 'ride' && leg.kind === 'ride'
						? minutesBetween(prev.arrive, leg.depart)
						: null}

				{#if wait}
					<li class="grid grid-cols-[46px_22px_1fr]">
						<span></span>
						<span class="relative">
							<span class="absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 bg-line"></span>
						</span>
						<div class="flex items-center gap-1.5 py-1 pr-1 text-[10.5px] leading-none text-muted">
							<svg viewBox="0 0 24 24" class="size-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2">
								<path d="M4 8h13l-3-3m3 3-3 3M20 16H7l3-3m-3 3 3 3" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
							乗換 {wait}分
						</div>
					</li>
				{/if}

				{#if leg.kind === 'walk'}
					<li class="grid grid-cols-[46px_22px_1fr]">
						<span></span>
						<span class="relative">
							<span class="absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 bg-line"></span>
						</span>
						<div class="flex items-center gap-2 py-1.5 pr-1">
							<img src="/icons/ic_lineicon_walking.svg" alt="" class="size-4 shrink-0 rounded-[3px]" />
							<span class="text-[11.5px] text-muted">徒歩 {leg.minutes ?? '—'}分</span>
						</div>
					</li>
				{:else}
					{@const line = leg.line}
					{@const color = line.color ?? '#8b939b'}
					{@const arrived = arrivedLabel(line)}

					<li class="relative">
						<span
							class="pointer-events-none absolute bottom-[20px] left-[55.5px] top-[10px] w-[3px]"
							style="background:{color}"
						></span>

						<div class="grid grid-cols-[46px_22px_1fr]">
							<span
								class="pr-2 text-right font-mono text-[13px] font-bold leading-[20px] tabular-nums {toneClass(
									line.from
								)}"
							>
								{leg.depart ?? '—'}
							</span>
							<span class="relative">
								<span
									class="absolute left-1/2 top-[10px] size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-bg"
									style="background:{color}"
								></span>
							</span>
							<div class="flex items-center gap-2 pb-1.5">
								<span class="truncate text-[13px] font-semibold leading-[20px]">{leg.from}</span>
								{#if line.from.platformName}
									<span class="ml-auto shrink-0 rounded border border-line px-1 py-px text-[9px] text-muted">
										{line.from.platformName}番線
									</span>
								{/if}
							</div>
						</div>

						<div class="grid grid-cols-[46px_22px_1fr]">
							<span></span>
							<span></span>
							<div class="flex items-center gap-2 py-2 pr-1">
								<img
									src={lineIconSrc(line.iconName, line.railKind)}
									alt=""
									class="size-5 shrink-0 rounded-[3px]"
								/>
								<div class="min-w-0">
									<p class="flex items-center gap-1.5 text-[11.5px] font-semibold leading-tight">
										<span class="truncate">{line.name}</span>
										{#if arrived}
											<button
												type="button"
												onclick={() => openTrip(line)}
												disabled={!line.tripCode || !engineVersion}
												class="shrink-0 rounded-full bg-jre/15 px-1.5 py-px text-[9px] font-bold text-jre transition active:bg-jre/25 disabled:opacity-100"
											>
												{arrived}
											</button>
										{/if}
										{#if lineDelay(line) > 0}
											<span class="shrink-0 rounded bg-warn/20 px-1 py-px text-[9px] font-bold text-warn">
												+{lineDelay(line)}分
											</span>
										{/if}
									</p>
									<p class="mt-0.5 truncate text-[10px] leading-tight text-muted">
										{#if line.boundFor}{line.boundFor}{/if}
										{#if line.boundFor && line.timeOnBoard}<span class="text-muted/50"> · </span>{/if}
										{#if line.timeOnBoard}{line.timeOnBoard}分{/if}
									</p>
									{#if line.viaList?.length}
										<button
											type="button"
											onclick={() => toggleStops(i)}
											aria-expanded={!!openStops[i]}
											class="mt-1 flex items-center gap-1 text-[10px] leading-tight text-muted transition hover:text-ink"
										>
											<svg
												viewBox="0 0 24 24"
												class="size-3 transition-transform {openStops[i] ? 'rotate-180' : ''}"
												fill="none"
												stroke="currentColor"
												stroke-width="2.5"
												stroke-linecap="round"
												stroke-linejoin="round"
											>
												<path d="M6 9l6 6 6-6" />
											</svg>
											途中 {line.viaList.length}駅
										</button>
									{/if}
								</div>
							</div>
						</div>

						{#if openStops[i] && line.viaList?.length}
							<div class="grid grid-cols-[46px_22px_1fr]">
								<span></span>
								<span></span>
								<ol class="my-1 -ml-[13px] pl-[13px]">
									{#each line.viaList as stop (stop.code)}
										<li class="relative py-[3px] pr-1 text-[11px] leading-tight text-muted">
											<span
												class="absolute -left-[13.5px] top-1/2 size-[5px] -translate-y-1/2 rounded-full"
												style="background:{color}"
											></span>
											{stop.name}
										</li>
									{/each}
								</ol>
							</div>
						{/if}

						<div class="grid h-[30px] grid-cols-[46px_22px_1fr] items-start">
							<span
								class="pr-2 text-right font-mono text-[13px] font-bold leading-[20px] tabular-nums {toneClass(
									line.to
								)}"
							>
								{leg.arrive ?? '—'}
							</span>
							<span class="relative">
								<span
									class="absolute left-1/2 top-[10px] size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-bg"
									style="background:{color}"
								></span>
							</span>
							<div class="flex items-center gap-2 pr-1">
								<span class="truncate text-[13px] font-semibold leading-[20px]">{leg.to}</span>
								{#if line.to.platformName}
									<span class="ml-auto shrink-0 rounded border border-line px-1 py-px text-[9px] text-muted">
										{line.to.platformName}番線
									</span>
								{/if}
							</div>
						</div>
					</li>

					{#if line.hasServiceStatus && line.serviceStatus?.delayStatus}
						<li class="grid grid-cols-[46px_22px_1fr]">
							<span></span>
							<span></span>
							<div class="mb-2 flex items-start gap-2 rounded-lg bg-warn/10 px-2.5 py-2">
								<svg viewBox="0 0 24 24" class="mt-px size-4 shrink-0 text-warn" fill="currentColor">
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
							</div>
						</li>
					{/if}
				{/if}
			{/each}
		</ol>
	</main>
{/if}

{#if tripLine}
	<div class="fixed inset-0 z-50 flex flex-col bg-bg">
		<header class="flex items-start gap-3 px-5 pb-2 pt-4">
			<div class="min-w-0 flex-1">
				<p class="truncate text-[14px] font-semibold text-ink">{tripLine.name}</p>
				<p class="mt-0.5 truncate text-[10px] text-muted">
					列車走行位置{#if tripLine.boundFor} · {tripLine.boundFor}{/if}{#if realtimeAt} · {realtimeLabel}時点{/if}
				</p>
			</div>
			<button
				type="button"
				onclick={closeTrip}
				aria-label="閉じる"
				class="grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:text-ink"
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</button>
		</header>

		<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-14">
			{#if tripLoading}
				<p class="py-12 text-center text-[12px] text-muted">走行位置を取得中…</p>
			{:else if tripError}
				<p class="py-12 text-center text-[12px] text-danger">{tripError}</p>
			{:else if tripView}
				{@const rc = tripView.lineColor ? '#' + tripView.lineColor : (tripLine.color ?? '#8b939b')}
				{@const cur = tripView.current}
				<ol class="mt-2">
					{#each tripView.stations as st, i (st.code + ':' + i)}
						<li class="relative flex min-h-[46px] items-center gap-2.5 pl-11">
							<span
								class="absolute left-[16px] top-0 h-full w-[3px] -translate-x-1/2"
								style="background:{rc}"
							></span>
							{#if cur && !cur.between && cur.index === i}
								<span
									class="absolute left-[16px] top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
									style="background:color-mix(in oklab, {rc} 32%, transparent)"
								>
									<span class="grid size-[26px] place-items-center rounded-[6px] bg-white text-[#0b0d0f]">
										<svg viewBox="0 0 24 24" class="size-4" fill="currentColor">
											<path d="M7 2h10a3 3 0 0 1 3 3v10a3 3 0 0 1-2 2.83V20a1 1 0 0 1-1 1h-.5a1 1 0 0 1-1-1v-1H8.5v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-2.17A3 3 0 0 1 4 15V5a3 3 0 0 1 3-3Zm0 3v6h10V5H7Zm2 8.25a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm6 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" />
										</svg>
									</span>
								</span>
							{:else}
								<span
									class="absolute left-[16px] top-1/2 size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-bg"
									style="background:{cur && i <= cur.index ? '#6d757d' : rc}"
								></span>
							{/if}
							<span class="truncate text-[13px] {cur && i < cur.index ? 'text-muted' : 'text-ink'}">
								{st.name}
							</span>
							{#if tripView.boardIndex === i}
								<span class="ml-auto shrink-0 rounded-full bg-jre px-2 py-0.5 text-[9px] font-bold text-white">
									乗車
								</span>
							{:else if tripView.alightIndex === i}
								<span class="ml-auto shrink-0 rounded-full bg-jre px-2 py-0.5 text-[9px] font-bold text-white">
									降車
								</span>
							{/if}
						</li>
						{#if cur?.between && cur.index === i && i + 1 < tripView.stations.length}
							<li class="relative flex min-h-[36px] items-center gap-2.5 pl-11">
								<span
									class="absolute left-[16px] top-0 h-full w-[3px] -translate-x-1/2"
									style="background:{rc}"
								></span>
								<span
									class="absolute left-[16px] top-1/2 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
									style="background:color-mix(in oklab, {rc} 32%, transparent)"
								>
									<span class="grid size-[24px] place-items-center rounded-[6px] bg-white text-[#0b0d0f]">
										<svg viewBox="0 0 24 24" class="size-3.5" fill="currentColor">
											<path d="M7 2h10a3 3 0 0 1 3 3v10a3 3 0 0 1-2 2.83V20a1 1 0 0 1-1 1h-.5a1 1 0 0 1-1-1v-1H8.5v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-2.17A3 3 0 0 1 4 15V5a3 3 0 0 1 3-3Zm0 3v6h10V5H7Zm2 8.25a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm6 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" />
										</svg>
									</span>
								</span>
								<span class="text-[10px] text-muted">
									{st.name}〜{tripView.stations[i + 1].name} 走行中
								</span>
							</li>
						{/if}
					{/each}
				</ol>
				{#if !tripView.current}
					<p class="mt-4 text-[10px] text-muted">この列車の在線位置は取得できませんでした。</p>
				{/if}
			{/if}
		</div>
	</div>
{/if}
