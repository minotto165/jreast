import { Hono } from 'hono';
import { ApiError, jstNow, type RouteQuery } from '@jreast/core/jreast';
import { ID, pointType, searchRouteList, validDate, validTime } from '@jreast/core/search';

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

const clip = (v: string | null) => (v ?? '').trim().slice(0, 40);

/**
 * GET /v1/routes?from=&to=...&date=yyyyMMdd&time=HHmm
 * 出発時刻を1分間隔で10本並列に引いて候補を広げる。以下は任意。
 *  - steps=1     並列本数を1（上流1回）に減らす
 *  - slim=1      画面が使う項目だけに間引く
 *  - realtime=1  現在位置（「到着済み」）を付与
 *  - adaptive=1  先頭4本＋残り6本の2ウェーブ＋既出offset省略（実験用）
 */
export const routes = new Hono();

routes.get('/', async (c) => {
	const from = c.req.query('from')?.trim() ?? '';
	const to = c.req.query('to')?.trim() ?? '';
	if (!ID.test(from) || !ID.test(to)) {
		return c.json({ error: 'from と to は地点ID（数字）で指定してください' }, 400);
	}

	const date = c.req.query('date')?.trim() || undefined;
	const time = c.req.query('time')?.trim() || undefined;
	if ((date && !validDate(date)) || (time && !validTime(time))) {
		return c.json({ error: 'date/time の形式が不正です' }, 400);
	}

	const realtime = c.req.query('realtime') === '1';
	const hhmm = time ?? jstNow().time;
	const tMin = toMin(`${hhmm.slice(0, 2)}:${hhmm.slice(2)}`);

	const query: RouteQuery = {
		from,
		to,
		fromName: clip(c.req.query('fromName') ?? null),
		toName: clip(c.req.query('toName') ?? null),
		fromType: pointType(c.req.query('fromType')),
		toType: pointType(c.req.query('toType')),
		date,
		time,
		departureOrArrival: 0
	};

	try {
		const timings = c.req.query('timings') === '1';
		const steps = Math.min(Math.max(Number(c.req.query('steps') ?? 10) || 10, 1), 10);
		const slim = c.req.query('slim') === '1';
		const adaptive = c.req.query('adaptive') === '1';
		const result = await searchRouteList(query, tMin, realtime, { steps, slim, timings, adaptive });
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
