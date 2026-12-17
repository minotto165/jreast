import { Hono } from 'hono';
import { ApiError, jstNow, type RouteQuery } from '@jreast/core/jreast';
import {
	DEPARTURE_OFFSETS,
	ID,
	fetchFirstsByOffset,
	pointType,
	searchRouteList,
	validDate,
	validTime
} from '@jreast/core/search';

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

const clip = (v: string | null) => (v ?? '').trim().slice(0, 40);

type CommonInput = {
	query: RouteQuery;
	realtime: boolean;
	tMin: number;
	resolvedDate: string;
	resolvedTime: string;
};

const readCommon = (get: (key: string) => string | undefined): CommonInput | { error: string } => {
	const from = get('from')?.trim() ?? '';
	const to = get('to')?.trim() ?? '';
	if (!ID.test(from) || !ID.test(to)) {
		return { error: 'from と to は地点ID（数字）で指定してください' };
	}
	const date = get('date')?.trim() || undefined;
	const time = get('time')?.trim() || undefined;
	if ((date && !validDate(date)) || (time && !validTime(time))) {
		return { error: 'date/time の形式が不正です' };
	}
	const now = jstNow();
	const resolvedDate = date ?? now.date;
	const resolvedTime = time ?? now.time;
	const tMin = toMin(`${resolvedTime.slice(0, 2)}:${resolvedTime.slice(2)}`);
	const query: RouteQuery = {
		from,
		to,
		fromName: clip(get('fromName') ?? null),
		toName: clip(get('toName') ?? null),
		fromType: pointType(get('fromType')),
		toType: pointType(get('toType')),
		date: resolvedDate,
		time: resolvedTime,
		departureOrArrival: 0
	};
	return { query, realtime: get('realtime') === '1', tMin, resolvedDate, resolvedTime };
};

/**
 * GET /v1/routes?from=&to=...&date=yyyyMMdd&time=HHmm
 * 出発時刻を1分間隔で10本並列に引いて候補を広げる。以下は任意。
 *  - steps=1     並列本数を1（上流1回）に減らす
 *  - slim=1      画面が使う項目だけに間引く
 *  - full=1      意味のある経路への絞り込みを行わず全件返す（既定は絞る）
 *  - realtime=1  現在位置（「到着済み」）を付与
 *  - adaptive=1  先頭4本＋残り6本の2ウェーブ＋既出offset省略（実験用）
 */
export const routes = new Hono();

/**
 * GET /v1/routes/firsts?from=&to=...&date=yyyyMMdd&time=HHmm&offsets=5,6,7,8,9
 * ファンアウト用の内部エンドポイント。指定オフセットの上流生応答だけを返す。
 */
routes.get('/firsts', async (c) => {
	const common = readCommon((k) => c.req.query(k));
	if ('error' in common) return c.json({ error: common.error }, 400);

	const offsets = [
		...new Set(
			(c.req.query('offsets') ?? '')
				.split(',')
				.map((v) => Number(v.trim()))
				.filter((n) => Number.isInteger(n) && n >= 0 && n < DEPARTURE_OFFSETS.length)
		)
	].sort((a, b) => a - b);
	if (!offsets.length || offsets.length > DEPARTURE_OFFSETS.length) {
		return c.json({ error: 'offsets は 0〜9 のカンマ区切りで指定してください' }, 400);
	}

	try {
		const entries = await fetchFirstsByOffset(common.query, common.realtime, offsets);
		return c.json({
			entries: entries.map(({ off, res }) => ({
				off,
				res: {
					engineVersion: res.engineVersion,
					realtimeUpdatedTime: res.realtimeUpdatedTime,
					routes: res.routes
				}
			}))
		});
	} catch (err) {
		return c.json({ error: String(err) }, err instanceof ApiError ? 502 : 500);
	}
});

routes.get('/', async (c) => {
	const common = readCommon((k) => c.req.query(k));
	if ('error' in common) return c.json({ error: common.error }, 400);
	const { query, realtime, tMin } = common;

	try {
		const timings = c.req.query('timings') === '1';
		const steps = Math.min(Math.max(Number(c.req.query('steps') ?? 10) || 10, 1), 10);
		const slim = c.req.query('slim') === '1';
		const full = c.req.query('full') === '1';
		const adaptive = c.req.query('adaptive') === '1';
		const result = await searchRouteList(query, tMin, realtime, { steps, slim, full, timings, adaptive });

		if (timings && result.timings) {
			const t = result.timings;
			c.header('x-timing', `p1=${t.p1} p2=${t.p2} search=${t.search} attach=${t.attach} total=${t.total}`);
		}
		return c.json({
			engineVersion: result.engineVersion,
			realtimeUpdatedTime: result.realtimeUpdatedTime,
			realtime: result.realtime,
			routes: result.routes,
			others: result.others,
			arrival: result.arrival
		});
	} catch (err) {
		return c.json({ error: String(err) }, err instanceof ApiError ? 502 : 500);
	}
});
