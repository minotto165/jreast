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
import { slimRoute } from './slim';
import type { Route } from './types';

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
export const DEPARTURE_STEPS = 5;

/** 出発基準のサンプリング間隔（分） */
export const DEPARTURE_STEP_MINUTES = 3;

export type SearchOptions = {
	/** 並列に引く出発時刻の数（1〜5）。1 なら上流1回だけ。既定 5 */
	steps?: number;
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

/**
 * 出発基準で steps 回（3分間隔）検索し、1つの一覧にまとめる。
 * 上流は1回の検索で「その時刻以降の代表数本」しか返さないため、
 * T, T+3, T+6, … と時刻をずらして引くことで候補を広げる。
 *  - 到着が同じ a' のものを routes、遅い便を others に分ける
 */
export async function searchRouteList(
	query: RouteQuery,
	tMin: number,
	realtime: boolean,
	opts: SearchOptions = {}
): Promise<SearchResult> {
	const steps = Math.min(Math.max(opts.steps ?? DEPARTURE_STEPS, 1), DEPARTURE_STEPS);
	const slim = opts.slim ?? false;
	const tAll = performance.now();
	const timing = { p1: 0, p2: 0 };
	const { data, pool, others, arrival } = await searchAggregate(
		query,
		tMin,
		realtime,
		steps,
		timing
	);
	const tSearch = performance.now();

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

async function searchAggregate(
	query: RouteQuery,
	tMin: number,
	realtime: boolean,
	steps: number,
	timing: { p1: number; p2: number }
) {
	const tStart = performance.now();
	const baseDate = query.date ?? jstNow().date;
	const baseTime = query.time ?? jstNow().time;
	const settled = await Promise.allSettled(
		Array.from({ length: steps }, (_, i) => {
			const t = offsetDateTime(baseDate, baseTime, i * DEPARTURE_STEP_MINUTES);
			return searchRoutes({ ...query, date: t.date, time: t.time, departureOrArrival: 0 }, realtime);
		})
	);
	timing.p1 = Math.round(performance.now() - tStart);
	const firsts = settled
		.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof searchRoutes>>> => r.status === 'fulfilled')
		.map((r) => r.value);
	if (!firsts.length) {
		const err = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
		throw err?.reason ?? new Error('no result');
	}
	const first = firsts[0];

	// 到着基準は「a までに着く」便しか返さないので、出発基準の結果も合わせて
	// 遅い便（バスなど）まで一覧に出す。重複は署名で落とす。
	const seen = new Set<string>();
	const signature = (r: Route) =>
		JSON.stringify([
			r.lines.map((l) => [l.name, l.timeOnBoard, l.from?.viaTimetable?.departure?.date]),
			r.fareIc,
			r.fare
		]);
	const pool = firsts.flatMap((f) => f.routes).filter((r) => {
		// T より前に出発した便は候補にしない（もう乗れない）
		const d = summarize(r).depart;
		if (d == null || after(tMin, d) >= 720) return false;
		const key = signature(r);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});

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
