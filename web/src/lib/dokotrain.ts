/**
 * doko-train.jp（JR東日本の公開運行情報サイト「どこトレ」）の JSON API クライアント。
 * 静的 JSON なので認証・署名は不要。
 */
const BASE = 'https://doko-train.jp/json';
const UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type LineRow = {
	lineId: string;
	lineName: string;
	dokotrainId: string;
	dokotrainName: string;
};

type RawLine = {
	LINE_ID: string;
	LINE_NAME: string;
	LINE_dokotrain_ID: string;
	LINE_dokotrain_NAME: string;
};

async function getJson<T>(path: string): Promise<T> {
	const res = await fetch(`${BASE}/${path}`, {
		headers: { 'User-Agent': UA, Accept: 'application/json' },
		cache: 'no-store'
	});
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
	return (await res.json()) as T;
}

export async function lines(): Promise<LineRow[]> {
	const d = await getJson<{ LINE: Record<string, RawLine> }>('line/dokotrain_line_master.json');
	return Object.values(d.LINE).map((v) => ({
		lineId: v.LINE_ID,
		lineName: v.LINE_dokotrain_NAME || v.LINE_NAME || v.LINE_ID,
		dokotrainId: v.LINE_dokotrain_ID,
		dokotrainName: v.LINE_dokotrain_NAME
	}));
}

export type LineStatus = {
	lineId: string;
	name: string;
	status: string;
	delayMinutes: number;
};

/** 運行情報（線区ごとの平常/遅延/運転見合わせ） */
export async function lineStatuses(): Promise<LineStatus[]> {
	const [master, status] = await Promise.all([
		lines(),
		getJson<{ LINE_STATUS: Record<string, Record<string, number | string>> }>(
			'trainstatus/lines_status.json'
		)
	]);
	const byId = new Map<string, LineRow>();
	for (const l of master) {
		if (!byId.has(l.lineId)) byId.set(l.lineId, l);
		if (!byId.has(l.dokotrainId)) byId.set(l.dokotrainId, l);
	}
	const out: LineStatus[] = [];
	for (const [id, s] of Object.entries(status.LINE_STATUS)) {
		const total = Number(s.LINE_STAT_TOTAL ?? 0);
		out.push({
			lineId: id,
			name: byId.get(id)?.lineName ?? id,
			status: total === 0 ? '平常運転' : total === 1 ? '遅延' : total === 2 ? '運転見合わせ' : `状態${total}`,
			delayMinutes: Number(s.MAX_DELAY_MINUTES ?? 0)
		});
	}
	return out.sort((a, b) => (b.status === '平常運転' ? -1 : 1) - (a.status === '平常運転' ? -1 : 1));
}

type Sdl = {
	RLSTC_LNAME: string;
	STA_TM?: number;
	STD_TM?: number;
	STA?: string;
	STD?: string;
};
type RawTrain = {
	TRAIN_ID: string;
	TRAIN_TYPE: number;
	BOUND: string;
	START_RLSTC_LNAME: string;
	END_RLSTC_LNAME: string;
	SDL: Sdl[];
};

export type TrainPosition = {
	trainId: string;
	trainType: number;
	bound: string;
	from: string;
	to: string;
	state: 'running' | 'stopped';
	at: string;
	next: string;
	dest: string;
};

export async function diagram(dokotrainId: string): Promise<{ name: string; trains: RawTrain[] }> {
	const d = await getJson<{
		LINE_dokotrain_NAME: string;
		LINE_NAME: string;
		DIAGRAM: RawTrain[];
	}>(`diagram/line/${dokotrainId}.json`);
	return { name: d.LINE_dokotrain_NAME || d.LINE_NAME, trains: d.DIAGRAM };
}

/** ダイヤと現在時刻から各列車の現在位置を求める */
export function positionsAt(trains: RawTrain[], nowSec: number): TrainPosition[] {
	const out: TrainPosition[] = [];
	for (const t of trains) {
		const s = t.SDL;
		if (!s || s.length < 2) continue;
		for (let i = 0; i < s.length - 1; i++) {
			const a = s[i];
			const b = s[i + 1];
			const arrA = a.STA_TM ?? 0;
			const depA = a.STD_TM ?? 0;
			const arrB = b.STA_TM ?? b.STD_TM ?? 0;
			// 停車中
			if (arrA && depA && nowSec >= arrA && nowSec <= depA) {
				out.push({
					trainId: t.TRAIN_ID,
					trainType: t.TRAIN_TYPE,
					bound: t.BOUND,
					from: t.START_RLSTC_LNAME,
					to: t.END_RLSTC_LNAME,
					state: 'stopped',
					at: a.RLSTC_LNAME,
					next: b.RLSTC_LNAME,
					dest: t.END_RLSTC_LNAME
				});
				break;
			}
			// 駅間を走行中
			const dep = depA || arrA;
			if (dep && arrB && nowSec > dep && nowSec < arrB) {
				out.push({
					trainId: t.TRAIN_ID,
					trainType: t.TRAIN_TYPE,
					bound: t.BOUND,
					from: t.START_RLSTC_LNAME,
					to: t.END_RLSTC_LNAME,
					state: 'running',
					at: a.RLSTC_LNAME,
					next: b.RLSTC_LNAME,
					dest: t.END_RLSTC_LNAME
				});
				break;
			}
		}
	}
	return out;
}
