import type { RoutesResponse, Suggestion } from '#lib/types';

const API_BASE = 'https://jreapp-apgw.cloudrail.jp/com/api';

// OkHttp Interceptor が全リクエストに付けているヘッダ。
// これが無いとゲートウェイがルーティングせず 404 になる（`Platform` などが無いだけで 404）。
const APP_HEADERS: Record<string, string> = {
	Platform: 'android',
	'Application-Identifier': 'jp.co.jreast',
	'Client-Version': '1045', // BuildConfig.VERSION_CODE
	'X-Yamachan-Version': '19',
	Accept: 'application/json'
};

export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly body: string
	) {
		super(`JRE API ${status}`);
		this.name = 'ApiError';
	}
}

export async function comApi<T>(
	path: string,
	params: Record<string, string | number | boolean> = {}
): Promise<T> {
	const qs = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) qs.set(key, String(value));

	const res = await fetch(`${API_BASE}${path}?${qs}`, {
		headers: APP_HEADERS,
		signal: AbortSignal.timeout(15_000)
	});
	const text = await res.text();
	if (!res.ok) throw new ApiError(res.status, text);
	try {
		return JSON.parse(text) as T;
	} catch {
		throw new ApiError(res.status, text);
	}
}

export function suggest(keyword: string) {
	return comApi<Suggestion>('/stationinfo/suggestion', { keyword });
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `SimpleDateFormat("yyyyMMdd")` — 区切り無し8桁 */
export const yyyymmdd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
/** `SimpleDateFormat("HHmm")` — 区切り無し4桁 */
export const hhmm = (d: Date) => `${pad(d.getHours())}${pad(d.getMinutes())}`;

/**
 * `SearchResultRoutesQueryParams.a()` と同じ全クエリを組み立てる。
 * 引数は Map のみで @Header / @Path は無い。
 */
export function routeParams(opts: {
	from: string;
	to: string;
	fromName?: string;
	toName?: string;
	when?: Date;
}): Record<string, string> {
	const when = opts.when ?? new Date();
	return {
		from: opts.from,
		to: opts.to,
		fromName: opts.fromName ?? '',
		fromType: 'station',
		toName: opts.toName ?? '',
		toType: 'station',
		date: yyyymmdd(when),
		time: hhmm(when),
		departureOrArrival: '0',
		departureOrArrivalForPriority: '0',
		// MD5(OLD_UIDPRF) の大文字 hex。未設定時は MD5("")。
		hashedUserId: 'D41D8CD98F00B204E9800998ECF8427E',
		useValOpStatus: 'true',
		shinkansen: 'true',
		shinkansenNozomi: 'true',
		expressTrain: 'true',
		normalbus: 'true',
		expressbus: 'true',
		plane: 'true',
		ship: 'true',
		taxi: 'false',
		shareCycle: 'false',
		fare: '0',
		transferTime: '0'
	};
}

export function searchRoutes(opts: {
	from: string;
	to: string;
	fromName?: string;
	toName?: string;
	when?: Date;
}) {
	return comApi<RoutesResponse>('/mix/routes', routeParams(opts));
}
