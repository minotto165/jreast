import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allow } from '#lib/server/ratelimit';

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

/** 任意の URL をそのまま叩いて中身を見るためのプロキシ（デバッグ用）。 */
export const GET: RequestHandler = async ({ url, getClientAddress }) => {
	if (!allow('raw', getClientAddress())) {
		return json({ error: 'リクエストが多すぎます' }, { status: 429 });
	}

	const raw = url.searchParams.get('url');
	if (!raw) return json({ error: 'url は必須' }, { status: 400 });

	let target: URL;
	try {
		target = new URL(raw);
	} catch {
		return json({ error: 'url が不正です' }, { status: 400 });
	}
	if (target.protocol !== 'https:') {
		return json({ error: 'https のみ許可しています' }, { status: 400 });
	}
	const host = target.hostname.toLowerCase();
	const rule = ALLOWED.find(
		(r) => r.host === host && r.paths.some((p) => target.pathname.startsWith(p))
	);
	if (!rule) return json({ error: 'url not allowed' }, { status: 400 });

	let res: Response;
	try {
		res = await fetch(target, {
			headers: { ...APP_HEADERS, Accept: 'application/json' },
			signal: AbortSignal.timeout(15_000)
		});
	} catch (err) {
		return json({ error: String(err) }, { status: 502 });
	}

	const contentType = res.headers.get('content-type') ?? '';
	if (!/^(application|text)\/(json|plain|[\w.+-]+\+json)/i.test(contentType)) {
		return json({ error: `content-type が許可外です: ${contentType}` }, { status: 502 });
	}

	const buf = await res.arrayBuffer();
	if (buf.byteLength > MAX_BYTES) {
		return json({ error: 'レスポンスが大きすぎます' }, { status: 502 });
	}

	return new Response(buf, {
		status: res.status,
		headers: {
			'Content-Type': contentType,
			'X-Content-Type-Options': 'nosniff',
			'Cache-Control': 'no-store'
		}
	});
};
