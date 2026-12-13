import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allow } from '#lib/server/ratelimit';
import { suggestPoints } from '#lib/server/jreast';

export const GET: RequestHandler = async ({ url, getClientAddress }) => {
	if (!allow('suggest', getClientAddress())) {
		return json({ items: [], error: 'リクエストが多すぎます' }, { status: 429 });
	}
	const keyword = (url.searchParams.get('keyword') ?? '').trim().slice(0, 40);
	if (keyword.length < 1) return json({ items: [] });

	try {
		const items = await suggestPoints(keyword);
		return json({ items });
	} catch (err) {
		return json({ items: [], error: String(err) }, { status: 502 });
	}
};
