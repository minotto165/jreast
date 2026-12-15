import type { Line, Point, Route } from './types';
import { isWalk, summarize } from './route';

/**
 * 列車種別。今のところ判定に対応しているのは小田急線と井の頭線だけ。
 * それ以外は `other` として中庸の重みで扱う。
 */
export type Kind = 'local' | 'semi' | 'express' | 'rapidExpress' | 'other';

const SUPPORTED = /小田急|井の頭線/;

/** 上から順に判定する（「快速急行」を「急行」より先に見る） */
const RULES: [RegExp, Kind][] = [
	[/快速急行/, 'rapidExpress'],
	[/通勤急行/, 'express'],
	[/急行/, 'express'],
	[/準急/, 'semi'],
	[/各駅停車|各停|普通/, 'local']
];

/** 停車駅が少ないほど値が大きい＝混みやすい。 */
const WEIGHT: Record<Kind, number> = {
	local: 0.15,
	semi: 0.2,
	express: 0.6,
	rapidExpress: 0.9,
	other: 0.5
};

export function kindOf(line: Line): Kind {
	if (isWalk(line) || !SUPPORTED.test(line.name)) return 'other';
	for (const [re, kind] of RULES) if (re.test(line.name)) return kind;
	// 「小田急小田原線」「京王井の頭線」のように種別が付かないものは各駅停車
	return 'local';
}

/** その路線の乗車1分あたりの不快度重み。 */
export function discomfortWeight(line: Line): number {
	return WEIGHT[kindOf(line)];
}

export const kindLabel: Record<Kind, string> = {
	local: '各停',
	semi: '準急',
	express: '急行',
	rapidExpress: '快速急行',
	other: ''
};

/** 乗換1回あたりの手間（階段・ホーム移動）。 */
const TRANSFER_PENALTY = 2;

/** ホームで待つ1分の重み。座って乗る各停（0.15）より重い。 */
const WAIT_WEIGHT = 0.5;

/** 待ち時間として数える上限（分）。 */
const WAIT_CAP = 60;

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

/** 地点の時刻。時刻表が無ければ accuracy を使う。 */
const clock = (p: Point | null | undefined, which: 'departure' | 'arrival') => {
	const t = p?.viaTimetable?.[which]?.date;
	if (t) return toMin(t);
	const a = p?.accuracy;
	if (!a) return null;
	return Number(a.hour) * 60 + Number(a.min);
};

export const hasSurcharge = (route: Route) => route.lines.some((l) => l.isPaidExpress);

/**
 * 不快度（小さいほど楽）。
 * 乗車分数 × 種別の重み ＋ 乗換待ちの分数 × 待ち重み ＋ 乗換回数のペナルティ。
 * 時差（何時だから何倍）は使わない。
 */
export function discomfort(route: Route): number {
	let score = 0;
	let prevArrival: number | null = null;
	for (const line of route.lines) {
		if (isWalk(line)) continue;
		const minutes = Number(line.timeOnBoard) || 0;
		score += minutes * WEIGHT[kindOf(line)];

		const dep = clock(line.from, 'departure');
		if (dep != null && prevArrival != null) {
			const wait = Math.min(((dep - prevArrival + 1440) % 1440) || 0, WAIT_CAP);
			score += wait * WAIT_WEIGHT;
		}
		prevArrival = clock(line.to, 'arrival');
	}
	return score + summarize(route).transfers * TRANSFER_PENALTY;
}

export type Mode = 'early' | 'late' | 'comfort' | 'cheap';

/** 到着が同じプールを、モードごとの好み順に並べ替える。 */
export function rank(routes: Route[], mode: Mode): Route[] {
	const list = routes.filter((r) => mode !== 'comfort' || !hasSurcharge(r));
	const key = (r: Route) => {
		const s = summarize(r);
		return { depart: s.depart, arrive: s.arrive, fare: s.fare ?? Infinity };
	};
	list.sort((a, b) => {
		const ka = key(a);
		const kb = key(b);
		if (mode === 'early') return (ka.depart ?? '').localeCompare(kb.depart ?? '');
		if (mode === 'late') return (kb.depart ?? '').localeCompare(ka.depart ?? '');
		if (mode === 'cheap') return ka.fare - kb.fare;
		return discomfort(a) - discomfort(b);
	});
	return list;
}
