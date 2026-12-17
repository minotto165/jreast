import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ApiError, jstNow, type RouteQuery } from '#lib/server/jreast';
import {
	ID,
	pointType,
	searchRouteList,
	validDate,
	validTime
} from '../../../../../packages/core/src/search';

const toMin = (t: string) => {
	const [h, m] = t.split(':').map(Number);
	return h * 60 + m;
};

export const GET: RequestHandler = async ({ url }) => {
	const from = url.searchParams.get('from')?.trim() ?? '';
	const to = url.searchParams.get('to')?.trim() ?? '';
	if (!ID.test(from) || !ID.test(to)) {
		return json({ error: 'from と to は地点ID（数字）で指定してください' }, { status: 400 });
	}

	// `date` は yyyyMMdd、`time` は HHmm。省略時は JST の現在時刻。
	const date = url.searchParams.get('date')?.trim() || undefined;
	const time = url.searchParams.get('time')?.trim() || undefined;
	if ((date && !validDate(date)) || (time && !validTime(time))) {
		return json({ error: 'date/time の形式が不正です' }, { status: 400 });
	}

	// `realtime=1` で遅延を反映した経路を引く（既定はオフ）
	const realtime = url.searchParams.get('realtime') === '1';
	// `full=1` で意味のある経路への絞り込みを行わず全件返す
	const full = url.searchParams.get('full') === '1';
	const clip = (v: string | null) => (v ?? '').trim().slice(0, 40);
	const hhmm = time ?? jstNow().time;
	const tMin = toMin(`${hhmm.slice(0, 2)}:${hhmm.slice(2)}`);

	const query: RouteQuery = {
		from,
		to,
		fromName: clip(url.searchParams.get('fromName')),
		toName: clip(url.searchParams.get('toName')),
		fromType: pointType(url.searchParams.get('fromType')),
		toType: pointType(url.searchParams.get('toType')),
		date,
		time,
		departureOrArrival: 0
	};

	try {
		const result = await searchRouteList(query, tMin, realtime, {
			slim: true,
			full,
			timings: true
		});
		const t = result.timings;
		return json(
			{
				engineVersion: result.engineVersion,
				realtimeUpdatedTime: result.realtimeUpdatedTime,
				realtime: result.realtime,
				routes: result.routes,
				others: result.others,
				arrival: result.arrival
			},
			{
				headers: t
					? {
							'x-timing': `p1=${t.p1} p2=${t.p2} search=${t.search} attach=${t.attach} total=${t.total}`
						}
					: {}
			}
		);
	} catch (err) {
		const status = err instanceof ApiError ? 502 : 500;
		return json({ error: String(err) }, { status });
	}
};
