import type { Line, Route } from './types';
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
	semi: 0.3,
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

export const kindLabel: Record<Kind, string> = {
	local: '各停',
	semi: '準急',
	express: '急行',
	rapidExpress: '快速急行',
	other: ''
};

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

/** 平日の朝夕ラッシュ。休日判定まではしない。 */
const rush = (min: number) =>
	(min >= 7 * 60 && min < 9 * 60) || (min >= 17 * 60 && min < 19 * 60) ? 1.6 : 1;

export const hasSurcharge = (route: Route) => route.lines.some((l) => l.isPaidExpress);

/**
 * 不快度（小さいほど空いている）。乗車分数 × 種別の重み × ラッシュ補正 の合計に、
 * 乗換回数ぶんのペナルティを足す。
 */
export function discomfort(route: Route): number {
	let score = 0;
	for (const line of route.lines) {
		if (isWalk(line)) continue;
		const minutes = Number(line.timeOnBoard) || 0;
		const dep = line.from.viaTimetable?.departure?.date;
		score += minutes * WEIGHT[kindOf(line)] * (dep ? rush(toMin(dep)) : 1);
	}
	return score + summarize(route).transfers * 2;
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
