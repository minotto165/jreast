// 経路検索の集約ロジック。web と api の両方から同じ関数を使う。
// HTTP に依存しないので、Hono / SvelteKit どちらのハンドラからも呼べる。
import {
	attachTripPositions,
	jstNow,
	searchRoutes,
	type PointType,
	type RouteQuery,
} from './jreast';
import { summarize } from './route';
import { discomfort, discomfortWeight } from './rank';
import { slimRoute } from './slim';
import type { Line, Point, Route, RoutesResponse } from './types';

export const POINT_TYPES: PointType[] = ['station', 'busStop', 'poi', 'address'];

export const ID = /^\d{1,12}$/;

export function validDate(v: string) {
	if (!/^\d{8}$/.test(v)) return false;
	const mo = Number(v.slice(4, 6));
	const d = Number(v.slice(6, 8));
	return mo >= 1 && mo <= 12 && d >= 1 && d <= 31;
}

export function validTime(v: string) {
	if (!/^\d{4}$/.test(v)) return false;
	return Number(v.slice(0, 2)) < 24 && Number(v.slice(2, 4)) < 60;
}

export const pointType = (v: string | null | undefined): PointType =>
	POINT_TYPES.includes(v as PointType) ? (v as PointType) : 'station';

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

/** T から見た到着までの分数。日をまたいでも小さいほど早い。 */
const after = (from: number, hhmm: string | null) =>
	hhmm == null ? Infinity : (toMin(hhmm) - from + 1440) % 1440;

/** T から addMin 分後の date(yyyyMMdd) / time(HHmm)。日跨ぎも処理する。 */
export function offsetDateTime(date: string, time: string, addMin: number) {
	const total = toMin(`${time.slice(0, 2)}:${time.slice(2)}`) + addMin;
	const dayShift = Math.floor(total / 1440);
	const m = ((total % 1440) + 1440) % 1440;
	const d = new Date(
		Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8) + dayShift)
	);
	const ds = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
		d.getUTCDate()
	).padStart(2, '0')}`;
	const hh = String(Math.floor(m / 60)).padStart(2, '0');
	const mi = String(m % 60).padStart(2, '0');
	return { date: ds, time: `${hh}${mi}` };
}

/** 出発基準で引く本数（既定） */
export const DEPARTURE_STEPS = 10;

/**
 * 出発基準のサンプリング時刻（分）。先頭から steps 本を使う。
 * 1分刻みで連続した出発時刻を漏れなく拾うため、0〜9分を既定とする。
 */
export const DEPARTURE_OFFSETS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type SearchOptions = {
	/** 並列に引く出発時刻の数（1〜10）。1 なら上流1回だけ。既定 10 */
	steps?: number;
	/** 実験用: steps の代わりに使うオフセット（分）配列。最大10本 */
	offsets?: number[];
	/**
	 * 実験用: true にすると先頭4本と残りの2ウェーブで検索し、
	 * 第1ウェーブの応答に出た出発時刻のオフセットを第2ウェーブで省く。
	 * 既定 false は offsets を全部1ウェーブで並列に引く。
	 */
	adaptive?: boolean;
	/** 画面が使う項目だけに間引く。既定 false */
	slim?: boolean;
	timings?: boolean;
};

export type SearchTimings = { p1: number; p2: number; search: number; attach: number; total: number };

export type SearchResult = {
	engineVersion: string | null;
	realtimeUpdatedTime: string | null;
	realtime: boolean;
	/** 最早到着の経路 */
	routes: Route[];
	/** それより遅く着く経路（バスなど） */
	others: Route[];
	arrival: string | null;
	timings?: SearchTimings;
};

export type FirstEntry = { off: number; res: RoutesResponse };

/**
 * 指定したオフセットの上流検索だけを並列実行して、生の応答を返す。
 * 2 Worker ファンアウト用（集約・分割探索は呼び出し側で1回だけ行う）。
 */
export async function fetchFirstsByOffset(
	query: RouteQuery,
	realtime: boolean,
	offsets: readonly number[]
): Promise<FirstEntry[]> {
	const baseDate = query.date ?? jstNow().date;
	const baseTime = query.time ?? jstNow().time;
	const settled = await Promise.allSettled(
		offsets.map(async (off) => {
			const t = offsetDateTime(baseDate, baseTime, off);
			const res = await searchRoutes({ ...query, date: t.date, time: t.time, departureOrArrival: 0 }, realtime);
			return { off, res };
		})
	);
	const entries: FirstEntry[] = [];
	let lastError: unknown;
	for (const r of settled) {
		if (r.status === 'fulfilled') entries.push(r.value);
		else lastError ??= r.reason;
	}
	if (!entries.length) throw lastError ?? new Error('no result');
	return entries.sort((a, b) => a.off - b.off);
}

/**
 * 出発基準で steps 回（1分間隔）検索し、1つの一覧にまとめる。
 * 上流は1回の検索で「その時刻以降の代表数本」しか返さないため、
 * T, T+1, T+2, … と時刻をずらして引くことで候補を広げる。
 *  - 到着が同じ a' のものを routes、遅い便を others に分ける
 */
export async function searchRouteList(
	query: RouteQuery,
	tMin: number,
	realtime: boolean,
	opts: SearchOptions = {}
): Promise<SearchResult> {
	const steps = Math.min(Math.max(opts.offsets?.length ?? opts.steps ?? DEPARTURE_STEPS, 1), DEPARTURE_STEPS);
	const offsets = opts.offsets ? opts.offsets.slice(0, steps) : DEPARTURE_OFFSETS.slice(0, steps);
	const tAll = performance.now();
	const timing = { p1: 0, p2: 0 };
	const agg = await searchAggregate(
		query,
		tMin,
		realtime,
		offsets,
		timing,
		opts.adaptive ?? false
	);
	return packageResult(query, realtime, agg, timing, tAll, opts);
}

/**
 * 取得済みの upstream 生応答（2 Worker ファンアウトの結果など）から、通常の検索結果を作る。
 * 集約・分割探索は searchRouteList と完全に同じ処理を1回だけ実行する。
 */
export async function searchRouteListWithFirsts(
	query: RouteQuery,
	tMin: number,
	realtime: boolean,
	firsts: RoutesResponse[],
	opts: SearchOptions = {},
	meta?: { tStart?: number; p1?: number }
): Promise<SearchResult> {
	if (!firsts.length) throw new Error('no result');
	const tAll = meta?.tStart ?? performance.now();
	const timing = { p1: meta?.p1 ?? 0, p2: 0 };
	const agg = await aggregateFirsts(query, tMin, realtime, firsts);
	return packageResult(query, realtime, agg, timing, tAll, opts);
}

async function packageResult(
	query: RouteQuery,
	realtime: boolean,
	agg: { data: RoutesResponse; pool: Route[]; others: Route[]; arrival: string | null },
	timing: { p1: number; p2: number },
	tAll: number,
	opts: SearchOptions
): Promise<SearchResult> {
	const tSearch = performance.now();
	const slim = opts.slim ?? false;
	const { data, pool, others, arrival } = agg;
	const routes = pool;
	// 列車の現在位置（「○○に到着済み」チップ用）。取れなくても検索自体は返す。
	if (realtime) {
		await attachTripPositions([...routes, ...others], data.engineVersion).catch(() => {});
	}
	const tAttach = performance.now();

	return {
		engineVersion: data.engineVersion ?? null,
		realtimeUpdatedTime: data.realtimeUpdatedTime ?? null,
		realtime,
		routes: slim ? routes.map(slimRoute) : routes,
		others: slim ? others.map(slimRoute) : others,
		arrival,
		...(opts.timings
			? {
					timings: {
						p1: timing.p1,
						p2: timing.p2,
						search: Math.round(tSearch - tAll),
						attach: Math.round(tAttach - tSearch),
						total: Math.round(tAttach - tAll)
					}
				}
			: {})
	};
}


const routeSignature = (r: Route) =>
	JSON.stringify([
		r.lines.map((l) => [l.name, l.timeOnBoard, l.from?.viaTimetable?.departure?.date]),
		r.fareIc,
		r.fare
	]);

/** 乗換駅ステッチング（仮）: 上流が生成しない乗換接続を、乗換駅で分割探索して継ぎ足す。 */
const STITCH_MAX_STATIONS = 8;
/** 所要時間が長いほど候補駅を増やす（15分ごとに1駅、2〜8駅） */
const stitchStationLimit = (durationMin: number) =>
	Math.min(Math.max(Math.ceil(durationMin / 15), 2), STITCH_MAX_STATIONS);
const STITCH_MAX_ARRIVALS = 2;

type StitchStation = { code: string; name: string };
const isWalkLine = (l: { name: string }) => l.name.includes('徒歩');

const EXPRESS_TYPE = /(快速急行|通勤急行|区間急行|急行|準急|快速|特急|ライナー|新快速)/;
const isExpressLine = (name: string) => EXPRESS_TYPE.test(name);
/** 種別名を除いた路線キー（「小田急小田原線快速急行」→「小田急小田原線」） */
const lineKeyOf = (name: string) =>
	name.replace(/(快速急行|通勤急行|区間急行|急行|準急|快速|特急|ライナー|新快速).*$/, '');

/**
 * 種別ごとの優等停車駅は時刻帯によって運転状況が変わるため、
 * 観測した停車駅を路線ごとに和集合キャッシュして時刻帯非依存に使う。
 * 初回コールド時の取りこぼし対策として主要路線だけ静的フォールバックを持つ。
 */
const EXPRESS_STOP_FALLBACK: Record<string, StitchStation[]> = {
	'小田急小田原線': [
		{ code: '23044', name: '代々木上原' },
		{ code: '22723', name: '下北沢' },
		{ code: '22622', name: '経堂' },
		{ code: '22764', name: '成城学園前' },
		{ code: '23275', name: '登戸' },
		{ code: '23344', name: '向ケ丘遊園' }
	]
};
const expressStopCache = new Map<string, StitchStation[]>();

function mergeExpressStops(lineKey: string, observed: StitchStation[]): StitchStation[] {
	let cached = expressStopCache.get(lineKey);
	if (!cached) {
		cached = [...(EXPRESS_STOP_FALLBACK[lineKey] ?? [])];
		expressStopCache.set(lineKey, cached);
	}
	const seen = new Set(cached.map((s) => s.code));
	for (const s of observed) {
		if (seen.has(s.code)) continue;
		seen.add(s.code);
		cached.push(s);
	}
	return cached;
}

function stitchCandidates(pool: Route[], query: RouteQuery, maxStations: number): StitchStation[] {
	// 上流がすでに乗換駅として出している駅は、分割しても改善しないので候補から外す
	const transfer = new Set<string>();
	for (const r of pool) {
		const rides = r.lines.filter((l) => !isWalkLine(l));
		for (let i = 0; i + 1 < rides.length; i++) {
			const to = rides[i].to;
			const from = rides[i + 1].from;
			if (to?.name && to.name === from?.name) {
				if (to.code) transfer.add(to.code);
				transfer.add(to.name);
			}
		}
	}
	const exclude = new Set([query.from, query.to].filter((v): v is string => !!v));
	const out: StitchStation[] = [];
	const seen = new Set<string>();
	const add = (s: StitchStation) => {
		if (!s.code || !s.name || exclude.has(s.code) || seen.has(s.code)) return;
		if (transfer.has(s.code) || transfer.has(s.name)) return;
		seen.add(s.code);
		out.push(s);
	};
	// 候補は優等列車（急行・快速など）の停車駅を走行順に並べる。
	// 接続駅（乗換駅）を別途探す必要はない（優等停車駅がほぼ乗換駅を網羅する）。
	for (const r of pool) {
		for (const l of r.lines) {
			if (!isExpressLine(l.name)) continue;
			const observed = (l.viaList ?? []).map((v) => ({ code: v.code, name: v.name }));
			const cached = mergeExpressStops(lineKeyOf(l.name), observed);
			for (const s of cached) add(s);
		}
	}
	return out.slice(0, maxStations);
}

type RelaxedEdge = { to: string; cost: number };
type RelaxedGraph = Map<string, RelaxedEdge[]>;
const STITCH_TRANSFER_LB = 2;

type TimetableLike = {
	viaTimetable?: {
		departure?: { date?: string | null } | null;
		arrival?: { date?: string | null } | null;
	} | null;
};

const pointKeyOf = (p: { code?: string | null; name?: string | null } | null | undefined) => {
	if (!p) return null;
	if (p.code) return `c:${p.code}`;
	if (p.name) return `n:${p.name}`;
	return null;
};

const stationKeyOf = (s: StitchStation) => (s.code ? `c:${s.code}` : `n:${s.name}`);

const pointMatchesStation = (
	p: { code?: string | null; name?: string | null } | null | undefined,
	x: StitchStation
) => {
	if (!p) return false;
	if (p.code && x.code) return p.code === x.code;
	return p.name === x.name;
};

const minutesOfClock = (t: string | null | undefined) => {
	if (!t) return null;
	const m = /^(\d{1,2}):(\d{2})$/.exec(t);
	if (!m) return null;
	return Number(m[1]) * 60 + Number(m[2]);
};

const pointClock = (p: TimetableLike | null | undefined, which: 'departure' | 'arrival') =>
	minutesOfClock(p?.viaTimetable?.[which]?.date);

/**
 * 直通プールの路線（viaList の停車駅時刻を含む）から、待ち・乗換を無視した
 * 不快度の緩和グラフを作る。辺コストは区間乗車時間 × その路線の実 weight（下限）。
 */
function buildRelaxedGraph(routes: Route[]) {
	const adj: RelaxedGraph = new Map();
	const rev: RelaxedGraph = new Map();
	const add = (from: string, to: string, cost: number) => {
		if (!from || !to || from === to) return;
		const c = Number.isFinite(cost) && cost > 0 ? cost : 0;
		const list = adj.get(from) ?? [];
		list.push({ to, cost: c });
		adj.set(from, list);
		const rlist = rev.get(to) ?? [];
		rlist.push({ to: from, cost: c });
		rev.set(to, rlist);
	};
	for (const route of routes) {
		for (const l of route.lines) {
			const fromKey = pointKeyOf(l.from);
			const toKey = pointKeyOf(l.to);
			if (!fromKey || !toKey) continue;
			if (isWalkLine(l)) {
				add(fromKey, toKey, 0);
				continue;
			}
			const weight = discomfortWeight(l);
			const total = Number(l.timeOnBoard);
			add(fromKey, toKey, Number.isFinite(total) && total > 0 ? total * weight : 0);
			// viaList の時刻が取れる場合は停車駅間の辺も追加（より締まる下限になる）
			const via = (l.viaList ?? []) as (TimetableLike & { code: string; name: string })[];
			if (!via.length) continue;
			let prevKey: string | null = fromKey;
			let prevDep = pointClock(l.from, 'departure') ?? pointClock(l.from, 'arrival');
			for (const v of via) {
				const k = pointKeyOf(v);
				const arr = pointClock(v, 'arrival') ?? pointClock(v, 'departure');
				if (prevKey && k && prevDep != null && arr != null) {
					let d = arr - prevDep;
					if (d < 0) d += 1440;
					if (d >= 0 && d < 1440) add(prevKey, k, d * weight);
				}
				prevKey = k;
				prevDep = pointClock(v, 'departure') ?? arr;
			}
			const toArr = pointClock(l.to, 'arrival') ?? pointClock(l.to, 'departure');
			if (prevKey && toArr != null && prevDep != null) {
				let d = toArr - prevDep;
				if (d < 0) d += 1440;
				if (d >= 0 && d < 1440) add(prevKey, toKey, d * weight);
			}
		}
	}
	return { adj, rev };
}

function shortestCosts(graph: RelaxedGraph, source: string): Map<string, number> {
	const dist = new Map<string, number>();
	if (!graph.has(source)) return dist;
	dist.set(source, 0);
	const done = new Set<string>();
	while (true) {
		let cur: string | null = null;
		let curCost = Infinity;
		for (const [k, c] of dist) {
			if (!done.has(k) && c < curCost) {
				cur = k;
				curCost = c;
			}
		}
		if (cur == null) break;
		done.add(cur);
		for (const e of graph.get(cur) ?? []) {
			const nc = curCost + e.cost;
			const old = dist.get(e.to);
			if (old == null || nc < old) dist.set(e.to, nc);
		}
	}
	return dist;
}

function routeFromLines(lines: Line[]): Route | null {
	const rides = lines.filter((l) => !isWalkLine(l));
	if (!rides.length) return null;
	return {
		accuracy: null,
		fare: null,
		fareIc: null,
		transferCount: String(Math.max(rides.length - 1, 0)),
		distance: null,
		lines
	};
}


type RawViaPoint = {
	code?: string | null;
	name?: string | null;
	viaTimetable?: Point['viaTimetable'] | null;
};

type LineSeqStation = {
	key: string;
	code: string;
	name: string;
	point: Point | null;
	via: RawViaPoint | null;
};

const clockToAccuracy = (clock: string | null | undefined) => {
	if (!clock) return null;
	const m = /^(\d{1,2}):(\d{2})$/.exec(clock);
	if (!m) return null;
	return { hour: m[1].padStart(2, '0'), min: m[2] };
};

const pointFromVia = (template: Point, via: RawViaPoint): Point => {
	const timetable = via.viaTimetable ?? null;
	const clock = timetable?.departure?.date ?? timetable?.arrival?.date ?? null;
	return {
		code: String(via.code ?? template.code ?? ''),
		name: String(via.name ?? template.name ?? ''),
		accuracy: clockToAccuracy(clock),
		platform: null,
		platformName: null,
		realtimeStatus: null,
		delayMinutes: null,
		jrStationId: null,
		hasStationInfo: false,
		viaTimetable: timetable
	};
};

/** 路線の駅並び（from・viaList・to）。viaList は時刻付きの生データを保持する。 */
const lineSequence = (l: Line): LineSeqStation[] => {
	const seq: LineSeqStation[] = [];
	const fromKey = pointKeyOf(l.from);
	const toKey = pointKeyOf(l.to);
	const push = (
		v: { code?: string | null; name?: string | null },
		point: Point | null,
		via: RawViaPoint | null
	) => {
		const key = pointKeyOf(v);
		if (!key) return;
		if (seq.length && seq[seq.length - 1].key === key) return;
		seq.push({ key, code: String(v.code ?? ''), name: String(v.name ?? ''), point, via });
	};
	if (fromKey) push(l.from, l.from, null);
	const vias = (l.viaList ?? []) as unknown as RawViaPoint[];
	for (const v of vias) {
		const key = pointKeyOf(v);
		if (!key || key === fromKey || key === toKey) continue;
		push(v, null, v);
	}
	if (toKey) push(l.to, l.to, null);
	return seq;
};

const pointOfSequenceStation = (l: Line, station: LineSeqStation, asFrom: boolean): Point => {
	if (station.point) return station.point;
	const p = pointFromVia(l.from, station.via ?? { code: station.code, name: station.name });
	p.accuracy = asFrom
		? clockToAccuracy(p.viaTimetable?.departure?.date ?? p.viaTimetable?.arrival?.date)
		: clockToAccuracy(p.viaTimetable?.arrival?.date ?? p.viaTimetable?.departure?.date);
	return p;
};

/** 路線を viaList の途中駅で切り出す。 */
const sliceLine = (l: Line, seq: LineSeqStation[], start: number, end: number): Line => {
	if (start === 0 && end === seq.length - 1) return l;
	const fromPoint = pointOfSequenceStation(l, seq[start], true);
	const toPoint = pointOfSequenceStation(l, seq[end], false);
	const viaList = seq.slice(start + 1, end).map((s) => s.via ?? { code: s.code, name: s.name });
	const dep = minutesOfClock(fromPoint.viaTimetable?.departure?.date ?? fromPoint.viaTimetable?.arrival?.date);
	const arr = minutesOfClock(toPoint.viaTimetable?.arrival?.date ?? toPoint.viaTimetable?.departure?.date);
	let timeOnBoard = l.timeOnBoard;
	if (dep != null && arr != null) {
		let d = arr - dep;
		if (d < 0) d += 1440;
		if (d >= 0 && d < 1440) timeOnBoard = String(Math.round(d));
	}
	return {
		...l,
		from: fromPoint,
		to: toPoint,
		viaList: viaList as unknown as Line['viaList'],
		timeOnBoard,
		price: null,
		distance: null
	};
};

const segmentSignature = (r: Route) =>
	JSON.stringify(
		r.lines.map((l) => [
			l.name,
			l.from?.code,
			l.to?.code,
			l.from?.viaTimetable?.departure?.date,
			l.to?.viaTimetable?.arrival?.date
		])
	);

/** 直通プールの全経路を候補駅で前後に切り、prefix / suffix をローカル生成する。 */
function poolSegments(pool: Route[], x: StitchStation): { prefixes: Route[]; suffixes: Route[] } {
	const prefixes: Route[] = [];
	const suffixes: Route[] = [];
	const seenP = new Set<string>();
	const seenS = new Set<string>();
	const target = stationKeyOf(x);
	for (const route of pool) {
		for (let li = 0; li < route.lines.length; li++) {
			const line = route.lines[li];
			if (isWalkLine(line)) continue;
			const seq = lineSequence(line);
			const idx = seq.findIndex((s) => s.key === target);
			if (idx < 0) continue;
			const before = route.lines.slice(0, li);
			const after = route.lines.slice(li + 1);
			const preLines = idx > 0 ? [...before, sliceLine(line, seq, 0, idx)] : before;
			const pre = routeFromLines(preLines);
			if (pre) {
				const key = segmentSignature(pre);
				if (!seenP.has(key)) {
					seenP.add(key);
					prefixes.push(pre);
				}
			}
			const sufLines = idx < seq.length - 1 ? [sliceLine(line, seq, idx, seq.length - 1), ...after] : after;
			const suf = routeFromLines(sufLines);
			if (suf) {
				const key = segmentSignature(suf);
				if (!seenS.has(key)) {
					seenS.add(key);
					suffixes.push(suf);
				}
			}
		}
	}
	return { prefixes, suffixes };
}

const numeric = (v: string | null | undefined) => {
	if (v == null || v === '') return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
};

type FareQuote = { normal: number | null; ic: number | null };
/** 運賃区間: 同一会社・同一種別の連続した乗車。Go（バス等）は1路線ずつ別区間。 */
type FareSection = {
	company: string;
	railKind: string;
	fromCode: string;
	fromName: string;
	toCode: string;
	toName: string;
	lines: Route['lines'];
};

function fareSections(lines: Route['lines']): FareSection[] {
	const out: FareSection[] = [];
	for (const l of lines) {
		if (isWalkLine(l)) continue;
		const company = l.corporationName ?? '';
		const railKind = l.railKind ?? '';
		const prev = out[out.length - 1];
		if (prev && company && company === prev.company && railKind === prev.railKind && railKind !== 'Go') {
			prev.toCode = l.to?.code ?? '';
			prev.toName = l.to?.name ?? '';
			prev.lines.push(l);
		} else {
			out.push({
				company,
				railKind,
				fromCode: l.from?.code ?? '',
				fromName: l.from?.name ?? '',
				toCode: l.to?.code ?? '',
				toName: l.to?.name ?? '',
				lines: [l]
			});
		}
	}
	return out;
}

/** 区間内の price を合算（上流は区間先頭行に総額を入れ、以降は null）。 */
function sectionOwnFare(s: FareSection): FareQuote {
	let normal: number | null = null;
	let ic: number | null = null;
	for (const l of s.lines) {
		const n = numeric(l.price?.fare?.normal);
		const i = numeric(l.price?.fare?.ic);
		if (n != null) normal = (normal ?? 0) + n;
		if (i != null) ic = (ic ?? 0) + i;
	}
	return { normal, ic };
}

/**
 * 同一会社の乗り換えをまたぐ運賃は通し運賃（OD 依存）なので、
 * 分割した経路の運賃を足すと二重計上になる。上流レスポンスから区間運賃を蓄積し、
 * 合成経路の同一会社区間は「区間の始発→終着」の通し運賃に置き換える。
 */
type FareTable = {
	known: Map<string, FareQuote>;
	pending: Map<string, Promise<void>>;
};
const fareKey = (s: FareSection) =>
	`${s.company}|${s.fromCode || s.fromName}|${s.toCode || s.toName}`;

function createFareTable(): FareTable {
	return { known: new Map(), pending: new Map() };
}

function seedFareCache(table: FareTable, routes: Route[]) {
	for (const r of routes) {
		for (const s of fareSections(r.lines)) {
			const key = fareKey(s);
			if (table.known.has(key)) continue;
			const q = sectionOwnFare(s);
			if (q.ic != null || q.normal != null) table.known.set(key, q);
		}
	}
}

async function resolveComposedFare(
	table: FareTable,
	route: Route,
	query: RouteQuery,
	realtime: boolean,
	baseDate: string,
	baseTime: string
): Promise<void> {
	const sections = fareSections(route.lines);
	let normal = 0;
	let ic = 0;
	let allNormal = sections.length > 0;
	let allIc = sections.length > 0;
	for (const s of sections) {
		const key = fareKey(s);
		let q = table.known.get(key);
		if (!q && s.railKind !== 'Go') {
			let p = table.pending.get(key);
			if (!p) {
				p = (async () => {
					try {
						const res = await searchRoutes(
							{
								...query,
								from: s.fromCode,
								to: s.toCode,
								fromName: s.fromName,
								toName: s.toName,
								fromType: 'station',
								toType: 'station',
								date: baseDate,
								time: baseTime,
								departureOrArrival: 0
							},
							realtime
						);
						seedFareCache(table, res.routes);
					} catch {
						/* 失敗時は区間内合算にフォールバック */
					}
				})();
				table.pending.set(key, p);
			}
			await p;
			if (table.pending.get(key) === p) table.pending.delete(key);
			q = table.known.get(key);
		}
		const own = sectionOwnFare(s);
		const n = q?.normal ?? q?.ic ?? own.normal ?? own.ic;
		const i = q?.ic ?? q?.normal ?? own.ic ?? own.normal;
		if (n == null) allNormal = false;
		else normal += n;
		if (i == null) allIc = false;
		else ic += i;
	}
	route.fare = allNormal ? String(normal) : null;
	route.fareIc = allIc ? String(ic) : null;
}

function composeRoute(a: Route, b: Route): Route {
	const lines = [...a.lines, ...b.lines];
	const rides = lines.filter((l) => !isWalkLine(l));
	return {
		accuracy: null,
		fare: null,
		fareIc: null,
		transferCount: String(Math.max(rides.length - 1, 0)),
		distance: null,
		lines
	};
}

async function stitchExtra(
	query: RouteQuery,
	pool: Route[],
	realtime: boolean,
	tMin: number,
	fareTable: FareTable
): Promise<Route[]> {
	const baseDate = query.date ?? jstNow().date;
	const baseTime = query.time ?? jstNow().time;
	if (!pool.length) return [];

	// 1. 直通プールの最小不快度。分割合成ではこれを下回る候補だけを求める。
	let threshold = Infinity;
	for (const r of pool) threshold = Math.min(threshold, discomfort(r));

	// 2. 緩和グラフ下限で候補駅を篩い、下限の昇順に処理する
	const earliest = pool
		.map((r) => summarize(r).arrive)
		.filter((v): v is string => !!v)
		.map((v) => after(tMin, v))
		.reduce((m, v) => Math.min(m, v), Infinity);
	const maxStations = stitchStationLimit(Number.isFinite(earliest) ? earliest : 60);
	const cands = stitchCandidates(pool, query, maxStations);
	if (!cands.length) return [];
	const { adj, rev } = buildRelaxedGraph(pool);
	const fromCosts = shortestCosts(adj, `c:${query.from}`);
	const toCosts = shortestCosts(rev, `c:${query.to}`);
	const ranked = cands
		.map((x) => {
			const key = stationKeyOf(x);
			const a = fromCosts.get(key);
			const b = toCosts.get(key);
			const lower = a != null && b != null ? a + STITCH_TRANSFER_LB + b : null;
			return { x, suffixLower: b ?? 0, lower, order: lower ?? Infinity };
		})
		.filter((c) => c.lower == null || c.lower < threshold)
		.sort((a, b) => a.order - b.order);

	const extra: Route[] = [];
	const ridesOf = (r: Route) => r.lines.filter((l) => !isWalkLine(l)).length;

	// 3. prefix / suffix は直通プールの路線を viaList の途中駅でも切り出して作る。
	//    上流への追加リクエストは行わない。
	for (const cand of ranked) {
		if (cand.lower != null && cand.lower >= threshold) continue;
		const { prefixes, suffixes } = poolSegments(pool, cand.x);
		if (!prefixes.length || !suffixes.length) continue;
		const suffixInfo = suffixes
			.map((r) => ({ r, s: summarize(r) }))
			.filter((v) => !!v.s.depart && !!v.s.arrive);
		if (!suffixInfo.length) continue;

		const byArrival = new Map<string, Route>();
		for (const r of prefixes) {
			const arr = summarize(r).arrive;
			if (!arr) continue;
			const prev = byArrival.get(arr);
			if (!prev || ridesOf(r) < ridesOf(prev)) byArrival.set(arr, r);
		}
		const arrivals = [...byArrival.entries()]
			.map(([arr, prefix]) => ({ arr, prefix, d: discomfort(prefix) }))
			.filter((p) => p.d + STITCH_TRANSFER_LB + cand.suffixLower < threshold)
			.sort((a, b) => after(tMin, a.arr) - after(tMin, b.arr))
			.slice(0, STITCH_MAX_ARRIVALS);

		for (const { arr, prefix, d: prefixD } of arrivals) {
			if (prefixD + STITCH_TRANSFER_LB + cand.suffixLower >= threshold) continue;
			const arrMin = after(tMin, arr);
			const eligible = suffixInfo.filter((v) => after(tMin, v.s.depart) >= arrMin);
			if (!eligible.length) continue;
			let bestArr = Infinity;
			for (const e of eligible) bestArr = Math.min(bestArr, after(tMin, e.s.arrive));
			for (const e of eligible) {
				if (after(tMin, e.s.arrive) !== bestArr) continue;
				const composed = composeRoute(prefix, e.r);
				const d = discomfort(composed);
				if (d >= threshold) continue;
				try {
					await resolveComposedFare(fareTable, composed, query, realtime, baseDate, baseTime);
				} catch {
					continue;
				}
				extra.push(composed);
				if (d < threshold) threshold = d;
			}
		}
	}
	return extra;
}

/** 不快度・速度（所要時間）・運賃。小さいほど良い。欠損は Infinity。 */
function routeMetrics(r: Route) {
	const s = summarize(r);
	return {
		discomfort: discomfort(r),
		duration: s.duration ?? Infinity,
		fare: s.fare ?? Infinity
	};
}

/** 既存経路のどれか1本に、不快度・速度・運賃のすべてで勝てない（同値含む）か。 */
function dominatedByExisting(r: Route, existing: Route[]): boolean {
	const p = routeMetrics(r);
	return existing.some((e) => {
		const q = routeMetrics(e);
		return q.discomfort <= p.discomfort && q.duration <= p.duration && q.fare <= p.fare;
	});
}

async function searchAggregate(
	query: RouteQuery,
	tMin: number,
	realtime: boolean,
	offsets: readonly number[],
	timing: { p1: number; p2: number },
	adaptive: boolean
) {
	const tStart = performance.now();
	const baseDate = query.date ?? jstNow().date;
	const baseTime = query.time ?? jstNow().time;
	const queryAt = (off: number) => {
		const t = offsetDateTime(baseDate, baseTime, off);
		return searchRoutes({ ...query, date: t.date, time: t.time, departureOrArrival: 0 }, realtime);
	};

	const firsts: Awaited<ReturnType<typeof searchRoutes>>[] = [];
	if (!adaptive) {
		const settled = await Promise.allSettled(offsets.map((off) => queryAt(off)));
		timing.p1 = Math.round(performance.now() - tStart);
		for (const r of settled) if (r.status === 'fulfilled') firsts.push(r.value);
		if (!firsts.length) {
			const err = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
			throw err?.reason ?? new Error('no result');
		}
	} else {
		// 上流の同時接続上限(6)を考慮し、先頭4本と残り6本の2ウェーブに分ける。
		// 第1ウェーブの応答に出てきた出発時刻のオフセットは、第2ウェーブでは検索しない。
		// 第2ウェーブ同士は並列なので、第2ウェーブの結果からは省略判定しない。
		const split = Math.min(4, offsets.length);
		const wave1 = offsets.slice(0, split);
		const wave2All = offsets.slice(split);
		let lastError: unknown;
		const runWave = async (offs: readonly number[]) => {
			const settled = await Promise.allSettled(offs.map((off) => queryAt(off)));
			for (const r of settled) {
				if (r.status === 'fulfilled') firsts.push(r.value);
				else lastError ??= r.reason;
			}
		};
		await runWave(wave1);
		const seen = new Set<number>();
		for (const res of firsts) {
			for (const r of res.routes ?? []) {
				const d = summarize(r).depart;
				if (!d) continue;
				const depOff = after(tMin, d);
				if (Number.isInteger(depOff) && depOff > 0) seen.add(depOff);
			}
		}
		const wave2 = wave2All.filter((off) => !seen.has(off));
		await runWave(wave2);
		timing.p1 = Math.round(performance.now() - tStart);
		if (!firsts.length) throw lastError ?? new Error('no result');
	}
	return aggregateFirsts(query, tMin, realtime, firsts);
}

/** 取得済みの上流応答を集約して、pool・others・arrival を返す。 */
export async function aggregateFirsts(
	query: RouteQuery,
	tMin: number,
	realtime: boolean,
	firsts: RoutesResponse[]
) {
	const first = firsts[0];

	// 到着基準は「a までに着く」便しか返さないので、出発基準の結果も合わせて
	// 遅い便（バスなど）まで一覧に出す。重複は署名で落とす。
	const seen = new Set<string>();
	const pool = firsts.flatMap((f) => f.routes).filter((r) => {
		// T より前に出発した便は候補にしない（もう乗れない）
		const d = summarize(r).depart;
		if (d == null || after(tMin, d) >= 720) return false;
		const key = routeSignature(r);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});

	// 運賃の既知区間はこの検索で取得した結果だけから作る（リクエストをまたいで保持しない）
	const fareTable = createFareTable();
	seedFareCache(fareTable, firsts.flatMap((f) => f.routes));
	// 仮: 乗換駅で分割探索して継ぎ足したルートを候補に加える
	const extra = await stitchExtra(query, pool, realtime, tMin, fareTable).catch(() => [] as Route[]);
	for (const r of extra) {
		const d = summarize(r).depart;
		if (d == null || after(tMin, d) >= 720) continue;
		const key = routeSignature(r);
		if (seen.has(key)) continue;
		// 既存のどの経路と比べても、不快度・速度（所要時間）・運賃のいずれかで
		// 勝っている項目が無い提案は棄却する（既存経路のどれか1本に全項目で劣る・同等）。
		if (dominatedByExisting(r, pool)) continue;
		seen.add(key);
		pool.push(r);
	}

	const arrivals = pool.map((r) => summarize(r).arrive).filter((v): v is string => !!v);
	if (!arrivals.length)
		return { data: first, pool: first.routes, others: [] as Route[], arrival: null };

	const arrival = arrivals.reduce((best, t) => (after(tMin, t) < after(tMin, best) ? t : best));
	const final = pool.filter((r) => summarize(r).arrive === arrival);

	// 最短到着より遅い便（バスなど）は別枠で返す
	const rest = pool
		.filter((r) => summarize(r).arrive !== arrival)
		.sort((a, b) => after(tMin, summarize(a).arrive) - after(tMin, summarize(b).arrive));

	return { data: { ...first, routes: final }, pool: final, arrival, others: rest };
}
