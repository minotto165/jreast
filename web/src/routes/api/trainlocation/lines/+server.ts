import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ApiError, trainLocationLines } from '#lib/server/jreast';

export const GET: RequestHandler = async ({ url }) => {
	const stationId = url.searchParams.get('stationId')?.trim();
	if (!stationId) return json({ error: 'stationId は必須' }, { status: 400 });

	try {
		const lines = await trainLocationLines(stationId);
		return json({ lines });
	} catch (err) {
		const status = err instanceof ApiError ? 502 : 500;
		return json({ error: String(err) }, { status });
	}
};
