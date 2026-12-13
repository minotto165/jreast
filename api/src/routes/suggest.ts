import { Hono } from 'hono';
import { suggestPoints } from '@jreast/core/jreast';
import { allow } from '../ratelimit';

export const suggest = new Hono();

suggest.get('/', async (c) => {
	const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
	if (!allow('suggest', ip)) {
		return c.json({ items: [], error: 'リクエストが多すぎます' }, 429);
	}
	const keyword = (c.req.query('keyword') ?? '').trim().slice(0, 40);
	if (keyword.length < 1) return c.json({ items: [] });

	try {
		return c.json({ items: await suggestPoints(keyword) });
	} catch (err) {
		return c.json({ items: [], error: String(err) }, 502);
	}
});
