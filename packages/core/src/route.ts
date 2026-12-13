import type { Line, Point, Route } from './types';

const hm = (p: Point | null | undefined, which: 'departure' | 'arrival' = 'departure') =>
	p?.viaTimetable?.[which]?.date ?? null;

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

const shift = (t: string | null, delta: number) => {
	if (!t) return null;
	const total = ((toMin(t) + delta) % 1440 + 1440) % 1440;
	return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/**
 * 徒歩区間か。
 * バスも `railKind` は `Go` なので、名前で判別する（バスの name は「京王バス・宿３３…」など）。
 */
export const isWalk = (line: Line) => line.name.includes('徒歩');

/** バス区間か。 */
export const isBus = (line: Line) => !isWalk(line) && line.railKind === 'Go';

/** 区間の所要時間（分）。日をまたぐ場合は +1440。 */
export function duration(from: Point, to: Point): number | null {
	const start = hm(from, 'departure');
	const end = hm(to, 'arrival') ?? hm(to, 'departure');
	if (!start || !end) return null;
	const diff = toMin(end) - toMin(start);
	return diff < 0 ? diff + 24 * 60 : diff;
}

/** 地点の遅延分数（リアルタイム検索時のみ）。無ければ 0。 */
export function delayOf(p: Point | null | undefined): number {
	const n = Number(p?.delayMinutes ?? 0);
	return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 区間の遅延分数（到着側を優先）。 */
/** 時刻の色分け用。delay=遅れ, ontime=定刻, none=情報なし */
export type TimeTone = 'delay' | 'ontime' | 'none';

export function timeTone(p: Point | null | undefined): TimeTone {
	if (!p) return 'none';
	if (delayOf(p) > 0) return 'delay';
	return p.realtimeStatus === 'onTime' ? 'ontime' : 'none';
}

/** 経路の始点/終点の時刻トーン */
export function routeTone(route: Route, side: 'from' | 'to'): TimeTone {
	const rides = route.lines.filter((l) => !isWalk(l));
	const p = side === 'from' ? rides[0]?.from : rides.at(-1)?.to;
	return timeTone(p);
}

export const lineDelay = (line: Line): number =>
	delayOf(line.to) || delayOf(line.from);

/** 経路全体の最大遅延分数。0 なら遅延なし。 */
export function routeDelay(route: Route): number {
	let max = 0;
	for (const l of route.lines) {
		if (isWalk(l)) continue;
		const d = lineDelay(l);
		if (d > max) max = d;
	}
	return max;
}

/** 定刻（onTimeDate）と遅延反映後の時刻が違うとき、定刻を返す。 */
export function onTimeOf(
	p: Point | null | undefined,
	which: 'departure' | 'arrival' = 'departure'
): string | null {
	const t = p?.viaTimetable?.[which];
	if (!t) return null;
	return t.onTimeDate && t.onTimeDate !== t.date ? t.onTimeDate : null;
}

export function fmtDuration(min: number | null | undefined) {
	if (min == null) return '—';
	if (min < 60) return `${min}分`;
	const h = Math.floor(min / 60);
	const m = min % 60;
	return m ? `${h}時間${m}分` : `${h}時間`;
}

export type Summary = {
	depart: string | null;
	arrive: string | null;
	duration: number | null;
	transfers: number;
	fare: number | null;
};

/** 運賃（IC 優先）。欠損は null。 */
export function fareOf(route: Route): number | null {
	const raw = route.fareIc || route.fare;
	if (!raw) return null;
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export function summarize(route: Route): Summary {
	const rides = route.lines.filter((l) => !isWalk(l));

	// 時刻を持つ最初と最後の区間
	const first = route.lines.find((l) => hm(l.from, 'departure'));
	const last = [...route.lines]
		.reverse()
		.find((l) => hm(l.to, 'arrival') || hm(l.to, 'departure'));

	// 先頭・末尾の徒歩は時刻を持たないので timeOnBoard で補正する
	const firstAt = first ? route.lines.indexOf(first) : -1;
	const lastAt = last ? route.lines.lastIndexOf(last) : -1;
	const walkBefore = firstAt >= 0 ? route.lines.slice(0, firstAt) : [];
	const walkAfter = lastAt >= 0 ? route.lines.slice(lastAt + 1) : [];
	const leadMin = walkBefore
		.filter(isWalk)
		.reduce((sum, l) => sum + (Number(l.timeOnBoard) || 0), 0);
	const trailMin = walkAfter
		.filter(isWalk)
		.reduce((sum, l) => sum + (Number(l.timeOnBoard) || 0), 0);

	const depart = shift(first ? hm(first.from, 'departure') : null, -leadMin);
	const arrive = shift(
		last ? (hm(last.to, 'arrival') ?? hm(last.to, 'departure')) : null,
		trailMin
	);

	const apiTransfers = route.transferCount == null ? NaN : Number(route.transferCount);

	return {
		depart,
		arrive,
		duration:
			depart && arrive ? ((toMin(arrive) - toMin(depart) + 1440) % 1440) : null,
		transfers: Number.isFinite(apiTransfers)
			? apiTransfers
			: Math.max(rides.length - 1, 0),
		fare: fareOf(route)
	};
}

export const yen = (v: string | number | null | undefined) => {
	if (v == null || v === '') return '—';
	const n = Number(v);
	return Number.isFinite(n) ? `${n.toLocaleString('ja-JP')}円` : '—';
};

/** 各行の乗車時刻〜降車時刻 */
export function lineTimes(route: Route, index: number) {
	const line = route.lines[index];
	if (!line) return { depart: null, arrive: null };
	return {
		depart: hm(line.from, 'departure'),
		arrive: hm(line.to, 'arrival') ?? hm(line.to, 'departure')
	};
}
