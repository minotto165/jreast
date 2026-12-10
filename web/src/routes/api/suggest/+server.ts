import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { suggest } from '#lib/server/jreast';

export const GET: RequestHandler = async ({ url }) => {
	const keyword = url.searchParams.get('keyword')?.trim() ?? '';
	if (keyword.length < 1) return json({ items: [] });

	try {
		const data = await suggest(keyword);
		return json(data);
	} catch (err) {
		return json({ items: [], error: String(err) }, { status: 502 });
	}
};
