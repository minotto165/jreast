import type {
	Route,
	RoutesResponse,
	Suggestion,
	TrainLocationData,
	TrainLocationInfoEntry,
	TrainLocationLine,
	TrainLane,
	TrainLocationScreenDef,
	TrainLocationVersions,
	TrainLocationView,
	TripDetailView,
	TripPosition
} from './types';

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

/** サーバーの TZ に依存せず JST の壁時計を得る */
function jstParts(d = new Date()) {
	const fmt = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Asia/Tokyo',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	const out: Record<string, string> = {};
	for (const part of fmt.formatToParts(d)) {
		if (part.type !== 'literal') out[part.type] = part.value;
	}
	return out;
}

/** 現在の JST を `yyyyMMdd` / `HHmm` で返す */
export function jstNow() {
	const p = jstParts();
	return { date: `${p.year}${p.month}${p.day}`, time: `${p.hour}${p.minute}` };
}

/**
 * `SearchResultRoutesQueryParams.a()` と同じ全クエリを組み立てる。
 * 引数は Map のみで @Header / @Path は無い。
 */
export type PointType = 'station' | 'busStop' | 'poi' | 'address';

export type RouteQuery = {
	from: string;
	to: string;
	fromName?: string;
	toName?: string;
	fromType?: PointType;
	toType?: PointType;
	/** yyyyMMdd。省略時は JST の現在 */
	date?: string;
	/** HHmm。省略時は JST の現在 */
	time?: string;
	/** 0 = 出発時刻基準、1 = 到着時刻基準 */
	departureOrArrival?: 0 | 1;
};

export function routeParams(opts: RouteQuery): Record<string, string> {
	const now = jstNow();
	return {
		from: opts.from,
		to: opts.to,
		fromName: opts.fromName ?? '',
		fromType: opts.fromType ?? 'station',
		toName: opts.toName ?? '',
		toType: opts.toType ?? 'station',
		date: opts.date ?? now.date,
		time: opts.time ?? now.time,
		departureOrArrival: String(opts.departureOrArrival ?? 0),
		departureOrArrivalForPriority: String(opts.departureOrArrival ?? 0),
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

/**
 * 経路検索。`realtime` を立てると `/mix/routes/realtime` を使う。
 * こちらは各地点に `realtimeStatus` / `delayMinutes` / `viaTimetable.*.onTimeDate`
 * （定刻）が付き、`viaTimetable.*.date` は遅延を反映した時刻になる。
 */
export function searchRoutes(opts: RouteQuery, realtime = false) {
	const path = realtime ? '/mix/routes/realtime' : '/mix/routes';
	return comApi<RoutesResponse>(path, routeParams(opts));
}

// ---------------------------------------------------------------------------
// 列車の現在位置（realtime/tripDetail）
//
// 経路検索の各 line に `tripCode`（列車の運行単位 ID）が載るので、それを
// `realtime/tripDetail?tripCode=&engineVersion=` に渡すと、その列車の
// stopPattern（駅並び）と `currentLocation`（From=駅に在線 / Between=駅間）が返る。
// 経路詳細の「○○に到着済み」チップはこれを使う。
// ---------------------------------------------------------------------------

type TripDetailResponse = {
	trips?: Record<
		string,
		{
			tripCode: string;
			position?: string;
			stopPattern?: {
				stations?: { code: string; name: string; stopStatus?: string; index: number }[];
				lines?: { fromIndex: number; toIndex: number; name?: string; lineColor?: string }[];
				currentLocation?: {
					position?: string;
					fromIndex?: number | null;
					toIndex?: number | null;
				} | null;
			};
			from?: { station?: { code: string; name: string } };
		}
	>;
};

export function fetchTripDetail(tripCode: string, engineVersion: string) {
	return comApi<TripDetailResponse>('/realtime/tripDetail', { tripCode, engineVersion });
}

/** tripDetail から在線位置を求める。 */
function positionOf(trip: NonNullable<TripDetailResponse['trips']>[string]): TripPosition | null {
	const sp = trip.stopPattern;
	const loc = sp?.currentLocation;
	if (!sp || !loc) return null;
	const names = new Map((sp.stations ?? []).map((s) => [s.index, s.name]));
	const from = loc.fromIndex ?? null;
	if (loc.position === 'Between') {
		const station = (from != null && names.get(from)) || '';
		const to = (from != null && names.get(from + 1)) || undefined;
		if (!station) return null;
		return { station, to, between: true };
	}
	const station = (from != null && names.get(from)) || trip.from?.station?.name || '';
	return station ? { station, between: false } : null;
}

/**
 * 走行位置シート用の詳細。駅並びと在線位置、乗車/降車駅の位置を返す。
 */
export async function fetchTripView(
	tripCode: string,
	engineVersion: string,
	fromCode: string,
	toCode: string
): Promise<TripDetailView | null> {
	const data = await fetchTripDetail(tripCode, engineVersion);
	const trip = data.trips?.[tripCode] ?? Object.values(data.trips ?? {})[0];
	const sp = trip?.stopPattern;
	if (!trip || !sp) return null;

	const stations = [...(sp.stations ?? [])]
		.sort((a, b) => a.index - b.index)
		.map((s) => ({ code: String(s.code), name: s.name }));
	if (!stations.length) return null;

	const posOf = (index: number | null | undefined) => {
		if (index == null) return null;
		const sorted = [...(sp.stations ?? [])].sort((a, b) => a.index - b.index);
		const i = sorted.findIndex((s) => s.index === index);
		return i >= 0 ? i : null;
	};

	const loc = sp.currentLocation;
	const current =
		loc && posOf(loc.fromIndex) != null
			? { index: posOf(loc.fromIndex) as number, between: loc.position === 'Between' }
			: null;

	const board = stations.findIndex((s) => s.code === String(fromCode));
	const alight = stations.findIndex((s) => s.code === String(toCode));

	return {
		lineName: sp.lines?.[0]?.name ?? trip.from?.station?.name ?? '',
		lineColor: sp.lines?.[0]?.lineColor ?? null,
		stations,
		current,
		boardIndex: board >= 0 ? board : null,
		alightIndex: alight >= 0 ? alight : null
	};
}

/**
 * 経路の line に現在位置を付ける（realtime 検索時のみ・ベストエフォート）。
 * 取得できなかった line は `trip` 無しのまま。
 */
export async function attachTripPositions(routes: Route[], engineVersion: string | null | undefined) {
	if (!engineVersion) return;
	const codes = [
		...new Set(
			routes
				.flatMap((r) => r.lines.map((l) => l.tripCode))
				.filter((c): c is string => !!c)
		)
	].slice(0, 40);
	if (!codes.length) return;
	const settled = await Promise.allSettled(
		codes.map(async (code) => {
			const data = await fetchTripDetail(code, engineVersion);
			const trip = data.trips?.[code] ?? Object.values(data.trips ?? {})[0];
			return [code, trip ? positionOf(trip) : null] as const;
		})
	);
	const found = new Map<string, TripPosition>();
	for (const r of settled) {
		if (r.status === 'fulfilled' && r.value[1]) found.set(r.value[0], r.value[1]);
	}
	for (const route of routes) {
		for (const line of route.lines) {
			const pos = line.tripCode ? found.get(line.tripCode) : null;
			if (pos) line.trip = pos;
		}
	}
}

// ---------------------------------------------------------------------------
// 地点候補（駅・バス停・施設）
//
// `stationinfo/suggestion` は駅しか返さない。バス停や施設まで出すのは
// `itsmo/suggestions`（`type` で種別を切り替える）。
//   type=routePoints … 駅のみ / normalBus・expressBus … バス停を含む
// ---------------------------------------------------------------------------

export type SuggestPoint = {
	id: string;
	name: string;
	kind: 'station' | 'busStop';
};

type ItsmoPoint = { code: string; name: string; type?: string };
type ItsmoSuggest = {
	routePoints?: ItsmoPoint[];
	busStops?: ItsmoPoint[];
};

export async function suggestPoints(keyword: string, limit = 12): Promise<SuggestPoint[]> {
	const data = await comApi<ItsmoSuggest>('/itsmo/suggestions', {
		keyword,
		type: 'normalBus'
	});
	const stations = (data.routePoints ?? []).map((p) => ({
		id: p.code,
		name: p.name,
		kind: 'station' as const
	}));
	const buses = (data.busStops ?? []).map((p) => ({
		id: p.code,
		name: p.name,
		kind: 'busStop' as const
	}));
	return [...stations, ...buses].slice(0, limit);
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
	if (count > 1024) throw new Error('zip: エントリ数が多すぎます');
	let offset = view.getUint32(eocd + 16, true);
	const out = new Map<string, string>();
	const MAX_ENTRY = 8 * 1024 * 1024;

	for (let i = 0; i < count; i++) {
		if (offset + 46 > buf.byteLength) break;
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
		if (compSize > MAX_ENTRY) continue;
		if (localOffset + 30 > buf.byteLength) continue;
		if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
		const localNameLen = view.getUint16(localOffset + 26, true);
		const localExtraLen = view.getUint16(localOffset + 28, true);
		const start = localOffset + 30 + localNameLen + localExtraLen;
		if (start + compSize > buf.byteLength) continue;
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
	if (!def) throw new ApiError(404, `走行位置のダイヤ定義が見つかりません (${screenCode})`);

	const buf = await blobBuffer(`/${versions.transactionUrl}train_${screenCode}.json`);
	const data = JSON.parse(new TextDecoder().decode(buf)) as TrainLocationData;

	const tiles = (def.screenDef.tiles ?? []).map((t) => ({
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

	// レイアウトに存在しない tileId の列車は表示できないので件数だけ返す
	const knownTiles = new Set(tiles.map((t) => t.tileId));
	const unplaced = trains.filter((t) => !knownTiles.has(t.tileId)).length;

	const header = def.screenDef.screenHeader;
	const direction = def.screenDef.directionLabel;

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
		trains,
		unplaced
	};
}
