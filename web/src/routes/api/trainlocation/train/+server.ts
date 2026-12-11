import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ApiError, trainLocation } from '#lib/server/jreast';

export const GET: RequestHandler = async ({ url }) => {
	const screenCode = url.searchParams.get('screenCode')?.trim();
	if (!screenCode || !/^[0-9A-Za-z-]{1,16}$/.test(screenCode)) {
		return json({ error: 'screenCode が不正です' }, { status: 400 });
	}

	try {
		const view = await trainLocation(screenCode);
		return json(view);
	} catch (err) {
		const status = err instanceof ApiError ? err.status : 500;
		return json({ error: String(err) }, { status });
	}
};
