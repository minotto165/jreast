import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ApiError, searchRoutes } from '#lib/server/jreast';

export const GET: RequestHandler = async ({ url }) => {
	const from = url.searchParams.get('from')?.trim();
	const to = url.searchParams.get('to')?.trim();
	if (!from || !to) {
		return json({ error: 'from と to は必須' }, { status: 400 });
	}

	// `date` は yyyyMMdd、`time` は HHmm。省略時は現在時刻。
	const date = url.searchParams.get('date')?.trim();
	const time = url.searchParams.get('time')?.trim();
	let when = new Date();
	if (date && /^\d{8}$/.test(date)) {
		const hh = time && /^\d{4}$/.test(time) ? time.slice(0, 2) : '00';
		const mm = time && /^\d{4}$/.test(time) ? time.slice(2, 4) : '00';
		when = new Date(
			Number(date.slice(0, 4)),
			Number(date.slice(4, 6)) - 1,
			Number(date.slice(6, 8)),
			Number(hh),
			Number(mm)
		);
	}

	try {
		const data = await searchRoutes({
			from,
			to,
			fromName: url.searchParams.get('fromName') ?? '',
			toName: url.searchParams.get('toName') ?? '',
			when
		});
		return json(data);
	} catch (err) {
		const status = err instanceof ApiError ? 502 : 500;
		return json({ error: String(err) }, { status });
	}
};
