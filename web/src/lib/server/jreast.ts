import type {
	RoutesResponse,
	Suggestion,
	TrainLocationData,
	TrainLocationInfoEntry,
	TrainLocationLine,
	TrainLane,
	TrainLocationScreenDef,
	TrainLocationVersions,
	TrainLocationView
} from '#lib/types';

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

// ---------------------------------------------------------------------------
// 走行位置（trainlocation）
//
// アプリは 2 系統の base を使う:
//   - 路線一覧   `/com/api/trainlocation/lines?valStationId=<駅ID>`
//   - 本体データ `blob/staging/trainLocation/<root>/transaction/<ver>/train_<screenCode>.json`
// `screenDefMaster`（駅並び）は zip で配られ、中に `screen_def_master_<screenCode>.json` が入っている。
// 山手線だけは `yamanote/` 配下に別の version.json を持つ。
// ---------------------------------------------------------------------------

const TRAIN_LOCATION_BASE = 'https://jreapp-apgw.cloudrail.jp/blob/staging/trainLocation';

async function blobBuffer(path: string): Promise<ArrayBuffer> {
	const res = await fetch(`${TRAIN_LOCATION_BASE}${path}`, {
		headers: APP_HEADERS,
		signal: AbortSignal.timeout(20_000)
	});
	if (!res.ok) throw new ApiError(res.status, await res.text());
	return res.arrayBuffer();
}

/** zip の中央ディレクトリを読み、`.json` エントリだけを展開する（依存を増やさないため自前）。 */
async function unzipJson(buf: ArrayBuffer): Promise<Map<string, string>> {
	const view = new DataView(buf);
	const bytes = new Uint8Array(buf);
	const decoder = new TextDecoder();

	let eocd = -1;
	const min = Math.max(0, buf.byteLength - 65_557);
	for (let i = buf.byteLength - 22; i >= min; i--) {
		if (view.getUint32(i, true) === 0x06054b50) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new Error('zip: EOCD が見つかりません');

	const count = view.getUint16(eocd + 10, true);
	let offset = view.getUint32(eocd + 16, true);
	const out = new Map<string, string>();

	for (let i = 0; i < count; i++) {
		if (view.getUint32(offset, true) !== 0x02014b50) break;
		const method = view.getUint16(offset + 10, true);
		const compSize = view.getUint32(offset + 20, true);
		const nameLen = view.getUint16(offset + 28, true);
		const extraLen = view.getUint16(offset + 30, true);
		const commentLen = view.getUint16(offset + 32, true);
		const localOffset = view.getUint32(offset + 42, true);
		const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
		offset += 46 + nameLen + extraLen + commentLen;

		if (!name.endsWith('.json')) continue;
		if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
		const localNameLen = view.getUint16(localOffset + 26, true);
		const localExtraLen = view.getUint16(localOffset + 28, true);
		const start = localOffset + 30 + localNameLen + localExtraLen;
		const raw = bytes.subarray(start, start + compSize);

		if (method === 0) {
			out.set(name, decoder.decode(raw));
		} else if (method === 8) {
			const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
			out.set(name, await new Response(stream).text());
		}
	}
	return out;
}

type RootVersions = {
	screenDefUrl: string | null;
	transactionUrl: string | null;
};

const versionCache = new Map<string, { at: number; value: RootVersions }>();
const VERSION_TTL = 10 * 60_000;

async function rootVersions(root: string): Promise<RootVersions> {
	const hit = versionCache.get(root);
	if (hit && Date.now() - hit.at < VERSION_TTL) return hit.value;

	const buf = await blobBuffer(`/${root}/version/version.json`);
	const json = JSON.parse(new TextDecoder().decode(buf)) as TrainLocationVersions;
	const value: RootVersions = {
		screenDefUrl: json.screenDefMaster?.current?.url ?? null,
		transactionUrl: json.transaction?.current?.url ?? null
	};
	versionCache.set(root, { at: Date.now(), value });
	return value;
}

const screenDefCache = new Map<string, { at: number; files: Map<string, TrainLocationScreenDef> }>();
const SCREEN_DEF_TTL = 60 * 60_000;

async function screenDefs(root: string, url: string): Promise<Map<string, TrainLocationScreenDef>> {
	const key = `${root}:${url}`;
	const hit = screenDefCache.get(key);
	if (hit && Date.now() - hit.at < SCREEN_DEF_TTL) return hit.files;

	const entries = await unzipJson(await blobBuffer(`/${url}`));
	const files = new Map<string, TrainLocationScreenDef>();
	for (const [name, text] of entries) {
		// macOS の AppleDouble（`__MACOSX/._*.json`）が混ざるので除外する
		if (name.includes('__MACOSX') || name.split('/').at(-1)?.startsWith('._')) continue;
		const m = name.match(/screen_def_master_([^/]+)\.json$/);
		if (!m) continue;
		files.set(m[1], JSON.parse(text) as TrainLocationScreenDef);
	}
	screenDefCache.set(key, { at: Date.now(), files });
	return files;
}

/** 走行位置の路線一覧。`openType: 1` の路線がアプリ内の走行位置を持つ。 */
export function trainLocationLines(valStationId: string) {
	return comApi<TrainLocationLine[]>('/trainlocation/lines', {
		valStationId,
		targetOs: 'android'
	});
}

const SIDE_LABELS: Record<string, string> = {
	rightSide: '右',
	leftSide: '左',
	innerCircle: '内回り',
	outerCircle: '外回り'
};

export async function trainLocation(screenCode: string): Promise<TrainLocationView> {
	// 山手線は専用の master/transaction を持つ
	const root = screenCode === '68' ? 'yamanote' : 'jrelines';
	const versions = await rootVersions(root);
	if (!versions.screenDefUrl || !versions.transactionUrl) {
		throw new ApiError(404, '走行位置の version 情報がありません');
	}

	const defs = await screenDefs(root, versions.screenDefUrl);
	const def = defs.get(screenCode);

	const buf = await blobBuffer(`/${versions.transactionUrl}train_${screenCode}.json`);
	const data = JSON.parse(new TextDecoder().decode(buf)) as TrainLocationData;

	const tiles = (def?.screenDef.tiles ?? []).map((t) => ({
		tileId: t.tileId,
		kind: (t.type === 'station' ? 'station' : 'between') as 'station' | 'between',
		stationName: t.definition?.stationName?.ja ?? null,
		stationNumbering: t.definition?.stationNumberings?.[0]?.string ?? null
	}));

	const trains: TrainLocationView['trains'] = [];
	for (const entry of data.trainInfo ?? []) {
		for (const side of Object.keys(SIDE_LABELS)) {
			const lane = entry[side as keyof TrainLocationInfoEntry] as TrainLane | undefined;
			if (!lane) continue;
			for (const laneKey of ['lane1', 'lane2'] as const) {
				for (const t of lane[laneKey]?.trains ?? []) {
					const org = t.organizationBasicInfo?.[0];
					trains.push({
						tileId: entry.tileId,
						side,
						sideLabel: SIDE_LABELS[side],
						trainNo: t.trainNo,
						type: t.type?.fullName?.ja ?? t.type?.abbreviated?.ja ?? '',
						destination: org?.destination?.fullName?.ja ?? org?.destination?.abbreviated?.ja ?? '',
						lineName: org?.lineName?.ja ?? '',
						delay: t.delayMinute?.valid ? t.delayMinute.value : 0,
						cars: t.cars?.valid ? t.cars.value : null
					});
				}
			}
		}
	}

	const header = def?.screenDef.screenHeader;
	const direction = def?.screenDef.directionLabel;

	return {
		screenCode,
		lineName: header?.screenName?.ja ?? screenCode,
		lineColor: header?.lineColorCode ? `#${header.lineColorCode}` : '#888888',
		dateTime: data.dateTime ?? null,
		direction: {
			header: direction?.header?.ja ?? null,
			footer: direction?.footer?.ja ?? null
		},
		tiles,
		trains
	};
}
