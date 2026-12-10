import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import * as cheerio from 'cheerio';

const UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type Route = {
	index: number;
	depart: string;
	arrive: string;
	durationMin: number;
	rideMin: number;
	transfers: number;
	fare: number;
	distanceKm: number;
	lines: string[];
};

/** Yahoo!乗換案内の結果 HTML をパースして経路を返す */
export const GET: RequestHandler = async ({ url }) => {
	const from = url.searchParams.get('from');
	const to = url.searchParams.get('to');
	if (!from || !to) return json({ error: 'from and to required' }, { status: 400 });

	const now = new Date();
	const y = url.searchParams.get('y') ?? String(now.getFullYear());
	const m = url.searchParams.get('m') ?? String(now.getMonth() + 1);
	const d = url.searchParams.get('d') ?? String(now.getDate());
	const hh = url.searchParams.get('hh') ?? String(now.getHours()).padStart(2, '0');
	const mm = url.searchParams.get('mm') ?? String(now.getMinutes()).padStart(2, '0');
	const type = url.searchParams.get('type') ?? '1';
	const sort = url.searchParams.get('sort') ?? 'time';

	const qs = new URLSearchParams({
		from,
		to,
		y,
		m,
		d,
		hh,
		mm,
		type,
		ticket: 'ic',
		expkind: '1',
		ws: '3',
		s: '0',
		al: '1',
		shin: '1',
		ex: '1',
		hb: '1',
		lb: '1',
		sr: '1',
		sort
	});

	let html: string;
	try {
		const res = await fetch(`https://transit.yahoo.co.jp/search/result?${qs}`, {
			headers: { 'User-Agent': UA, Accept: 'text/html' },
			cache: 'no-store'
		});
		if (!res.ok) return json({ error: `yahoo: HTTP ${res.status}` }, { status: 502 });
		html = await res.text();
	} catch (err) {
		return json({ error: String(err) }, { status: 502 });
	}

	const $ = cheerio.load(html);
	const routes: Route[] = [];

	$('.routeSummary').each((i, el) => {
		const block = $(el);
		const text = block.text().replace(/\s+/g, ' ').trim();
		const flat = (re: RegExp) => text.match(re)?.[1] ?? '';

		const durationMin = Number(flat(/(\d+)分\s*（乗車/) || flat(/(\d+)分/));
		const rideMin = Number(flat(/（乗車\s*(\d+)分/) || durationMin);
		const dep = flat(/(\d{1,2}:\d{2})\s*発/);
		const arr = flat(/(\d{1,2}:\d{2})\s*着/);
		const transfers = Number(flat(/乗換[：:]\s*(\d+)\s*回/) || 0);
		const fare = Number(flat(/(\d[\d,]*)\s*円/).replace(/,/g, '') || 0);
		const distanceKm = Number(flat(/([\d.]+)\s*km/) || 0);

		const lines: string[] = [];
		const scope = block.parent().find('.routeDetail').length
			? block.parent().find('.routeDetail').first()
			: block.nextAll('.routeDetail').first();
		scope
			.find('.line, .transport')
			.each((_, l) => {
				const name = $(l).text().replace(/\s+/g, ' ').trim();
				if (name && !lines.includes(name)) lines.push(name);
			});

		if (!dep && !arr) return;
		routes.push({
			index: i + 1,
			depart: dep,
			arrive: arr,
			durationMin,
			rideMin,
			transfers,
			fare,
			distanceKm,
			lines: lines.slice(0, 8)
		});
	});

	return json({ from, to, routes, fetchedAt: new Date().toISOString() });
};
