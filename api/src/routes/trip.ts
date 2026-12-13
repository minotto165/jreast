import { Hono } from 'hono';
import { ApiError, fetchTripView } from '@jreast/core/jreast';
import { ID } from '@jreast/core/search';

export const trip = new Hono();

/**
 * GET /v1/trip?tripCode=&engineVersion=&fromCode=&toCode=
 * 列車の走行位置（駅並び・在線位置・乗車/降車駅）。
 */
trip.get('/', async (c) => {
	const tripCode = c.req.query('tripCode')?.trim() ?? '';
	const engineVersion = c.req.query('engineVersion')?.trim() ?? '';
	const fromCode = c.req.query('fromCode')?.trim() ?? '';
	const toCode = c.req.query('toCode')?.trim() ?? '';
	if (!ID.test(tripCode) || !engineVersion || !fromCode || !toCode) {
		return c.json({ error: 'tripCode / engineVersion / fromCode / toCode が必要です' }, 400);
	}
	try {
		const view = await fetchTripView(tripCode, engineVersion, fromCode, toCode);
		if (!view) return c.json({ error: '走行位置が取得できませんでした' }, 404);
		return c.json(view);
	} catch (err) {
		return c.json({ error: String(err) }, err instanceof ApiError ? 502 : 500);
	}
});
