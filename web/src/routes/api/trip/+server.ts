import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ApiError, fetchTripView } from '#lib/server/jreast';

const ID = /^\d{1,12}$/;

/**
 * 列車の走行位置（駅並び・在線位置・乗車/降車駅）。
 * `tripCode` は経路検索レスポンスの `lines[].tripCode`、`engineVersion` は同じレスポンスの値。
 */
export const GET: RequestHandler = async ({ url }) => {
	const tripCode = url.searchParams.get('tripCode')?.trim() ?? '';
	const engineVersion = url.searchParams.get('engineVersion')?.trim() ?? '';
	const fromCode = url.searchParams.get('fromCode')?.trim() ?? '';
	const toCode = url.searchParams.get('toCode')?.trim() ?? '';
	if (!ID.test(tripCode) || !engineVersion || !fromCode || !toCode) {
		return json({ error: 'tripCode / engineVersion / fromCode / toCode が必要です' }, { status: 400 });
	}
	try {
		const view = await fetchTripView(tripCode, engineVersion, fromCode, toCode);
		if (!view) return json({ error: '走行位置が取得できませんでした' }, { status: 404 });
		return json(view);
	} catch (err) {
		const status = err instanceof ApiError ? 502 : 500;
		return json({ error: String(err) }, { status });
	}
};
