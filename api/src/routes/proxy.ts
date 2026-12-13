import { Hono } from 'hono';
import { allow } from '../ratelimit';

const ALLOWED: { host: string; paths: string[] }[] = [
	{ host: 'jreapp-apgw.cloudrail.jp', paths: ['/com/api/', '/blob/'] },
	{
		host: 'frontdoorendpoint01-fheefececgbugmbf.z01.azurefd.net',
		paths: ['/com/api/', '/blob/']
	},
	{
		host: 'stgfrontdoorendpoint01-bna9cce6e0gbh3a2.z01.azurefd.net',
		paths: ['/com/api/', '/blob/']
	}
];

// `/com/api/*` はこの 4 ヘッダが無いと 404 を返す。
const APP_HEADERS: Record<string, string> = {
	Platform: 'android',
	'Application-Identifier': 'jp.co.jreast',
	'Client-Version': '1045',
	'X-Yamachan-Version': '19'
};

const MAX_BYTES = 2 * 1024 * 1024;

/** GET /v1/proxy?url=... 任意の URL をそのまま叩いて中身を見る（デバッグ用）。 */
export const proxy = new Hono();

proxy.get('/', async (c) => {
	const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
	if (!allow('proxy', ip)) return c.json({ error: 'リクエストが多すぎます' }, 429);

	const raw = c.req.query('url');
	if (!raw) return c.json({ error: 'url は必須' }, 400);

	let target: URL;
	try {
		target = new URL(raw);
	} catch {
		return c.json({ error: 'url が不正です' }, 400);
	}
	if (target.protocol !== 'https:') return c.json({ error: 'https のみ許可しています' }, 400);
	const host = target.hostname.toLowerCase();
	const ok = ALLOWED.some(
		(r) => r.host === host && r.paths.some((p) => target.pathname.startsWith(p))
	);
	if (!ok) return c.json({ error: 'url not allowed' }, 400);

	let res: Response;
	try {
		res = await fetch(target, {
			headers: { ...APP_HEADERS, Accept: 'application/json' },
			signal: AbortSignal.timeout(15_000)
		});
	} catch (err) {
		return c.json({ error: String(err) }, 502);
	}

	const contentType = res.headers.get('content-type') ?? '';
	if (!/^(application|text)\/(json|plain|[\w.+-]+\+json)/i.test(contentType)) {
		return c.json({ error: `content-type が許可外です: ${contentType}` }, 502);
	}

	const buf = await res.arrayBuffer();
	if (buf.byteLength > MAX_BYTES) return c.json({ error: 'レスポンスが大きすぎます' }, 502);

	return new Response(buf, {
		status: res.status,
		headers: {
			'Content-Type': contentType,
			'X-Content-Type-Options': 'nosniff',
			'Cache-Control': 'no-store'
		}
	});
});
