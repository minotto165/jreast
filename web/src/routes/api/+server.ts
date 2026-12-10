import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const ALLOWED = [
	'https://jreapp-apgw.cloudrail.jp/',
	'https://FrontDoorEndPoint01-fheefececgbugmbf.z01.azurefd.net/',
	'https://stgFrontDoorEndPoint01-bna9cce6e0gbh3a2.z01.azurefd.net/'
];

export const GET: RequestHandler = async ({ url }) => {
	const target = url.searchParams.get('url');
	if (!target || !ALLOWED.some((prefix) => target.startsWith(prefix))) {
		return json({ error: 'url not allowed' }, { status: 400 });
	}

	let res: Response;
	try {
		res = await fetch(target, {
			headers: {
				'User-Agent': 'jreast/0.1',
				Accept: 'application/json'
			}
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
