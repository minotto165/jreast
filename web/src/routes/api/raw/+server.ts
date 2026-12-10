import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const ALLOWED = [
	'https://jreapp-apgw.cloudrail.jp/',
	'https://FrontDoorEndPoint01-fheefececgbugmbf.z01.azurefd.net/',
	'https://stgFrontDoorEndPoint01-bna9cce6e0gbh3a2.z01.azurefd.net/'
];

// `/com/api/*` はこの 4 ヘッダが無いと 404 を返す。
const APP_HEADERS: Record<string, string> = {
	Platform: 'android',
	'Application-Identifier': 'jp.co.jreast',
	'Client-Version': '1045',
	'X-Yamachan-Version': '19'
};

/** 任意の URL をそのまま叩いて中身を見るためのプロキシ（デバッグ用）。 */
export const GET: RequestHandler = async ({ url }) => {
	const target = url.searchParams.get('url');
	if (!target || !ALLOWED.some((prefix) => target.startsWith(prefix))) {
		return json({ error: 'url not allowed' }, { status: 400 });
	}

	let res: Response;
	try {
		res = await fetch(target, {
			headers: { ...APP_HEADERS, Accept: 'application/json' },
			signal: AbortSignal.timeout(15_000)
		});
	} catch (err) {
		return json({ error: String(err) }, { status: 502 });
	}

	return new Response(await res.text(), {
		status: res.status,
		headers: {
			'Content-Type': res.headers.get('content-type') ?? 'application/json'
		}
	});
};
