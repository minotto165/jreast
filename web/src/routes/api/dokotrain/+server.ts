import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { diagram, lineStatuses, lines, positionsAt } from '../../../lib/dokotrain';

export const GET: RequestHandler = async ({ url }) => {
	const kind = url.searchParams.get('kind');
	try {
		if (kind === 'lines') return json(await lines());
		if (kind === 'status') return json(await lineStatuses());
		if (kind === 'positions') {
			const id = url.searchParams.get('line');
			if (!id) return json({ error: 'line required' }, { status: 400 });
			const d = await diagram(id);
			return json({ line: d.name, positions: positionsAt(d.trains, Math.floor(Date.now() / 1000)) });
		}
		return json({ error: 'unknown kind' }, { status: 400 });
	} catch (err) {
		return json({ error: String(err) }, { status: 502 });
	}
};
