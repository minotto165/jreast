import type { Point, Route } from './types';

const hm = (p: Point | null | undefined, which: 'departure' | 'arrival' = 'departure') =>
	p?.viaTimetable?.[which]?.date ?? null;

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

/** 区間の所要時間（分）。日をまたぐ場合は +1440。 */
export function duration(from: Point, to: Point): number | null {
	const start = hm(from, 'departure');
	const end = hm(to, 'arrival') ?? hm(to, 'departure');
	if (!start || !end) return null;
	const diff = toMin(end) - toMin(start);
	return diff < 0 ? diff + 24 * 60 : diff;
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
	distanceM: number | null;
};

/** 乗車時刻を持つ区間か（「徒歩」は時刻を持たない） */
const isRide = (line: Route['lines'][number]) => Boolean(line.from.viaTimetable?.departure?.date);

export function summarize(route: Route): Summary {
	const rides = route.lines.filter(isRide);
	const first = rides[0] ?? route.lines[0];
	const last = rides.at(-1) ?? route.lines.at(-1);

	const depart = first ? (hm(first.from, 'departure') ?? null) : null;
	const arrive = last ? (hm(last.to, 'arrival') ?? hm(last.to, 'departure') ?? null) : null;

	const lineMeters = route.lines.reduce((sum, l) => sum + Number(l.distance ?? 0), 0);
	const routeKm = Number(route.distance ?? 0);

	return {
		depart,
		arrive,
		duration: first && last ? duration(first.from, last.to) : null,
		// 乗換は「乗車区間の数 - 1」。徒歩はカウントしない。
		transfers: Math.max(rides.length - 1, 0),
		distanceM: routeKm > 0 ? routeKm * 1000 : lineMeters || null
	};
}

export const yen = (v: string | null | undefined) =>
	v ? `${Number(v).toLocaleString('ja-JP')}円` : '—';

/** 各行の乗車時刻〜降車時刻 */
export function lineTimes(route: Route, index: number) {
	const line = route.lines[index];
	if (!line) return { depart: null, arrive: null };
	return {
		depart: hm(line.from, 'departure'),
		arrive: hm(line.to, 'arrival') ?? hm(line.to, 'departure')
	};
}
