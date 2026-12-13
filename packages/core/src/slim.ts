// JR の生レスポンス（項目が多く 1 経路 ~10KB）を、画面が使う項目だけに絞る。
// `src/lib/types.ts` の Route / Line / Point がそのまま「必要な項目」の一覧。
// ここで落とした項目はクライアントに届かないので、型に足す前に必ず此処も足すこと。
import type { Line, Point, Route, ServiceStatus } from './types';

type Any = Record<string, any>;

const str = (v: unknown): string | null =>
	v == null || v === '' ? null : String(v);

const point = (p: Any | null | undefined): Point | null => {
	if (!p) return null;
	const tt = p.viaTimetable;
	return {
		code: String(p.code ?? ''),
		name: String(p.name ?? ''),
		accuracy: p.accuracy
			? { hour: String(p.accuracy.hour), min: String(p.accuracy.min) }
			: null,
		platform: p.platform
			? {
					number: str(p.platform.number),
					plannedNumber: str(p.platform.plannedNumber),
				}
			: null,
		platformName: str(p.platformName),
		realtimeStatus: str(p.realtimeStatus),
		delayMinutes: str(p.delayMinutes),
		jrStationId: str(p.jrStationId),
		hasStationInfo: Boolean(p.hasStationInfo),
		viaTimetable: tt
			? {
					departure: tt.departure
						? {
								date: String(tt.departure.date ?? ''),
								onTimeDate: str(tt.departure.onTimeDate),
							}
						: null,
					arrival: tt.arrival
						? {
								date: String(tt.arrival.date ?? ''),
								onTimeDate: str(tt.arrival.onTimeDate),
							}
						: null,
				}
			: null,
	};
};

const serviceStatus = (s: Any | null | undefined): ServiceStatus | null => {
	if (!s) return null;
	return {
		infoDate: String(s.infoDate ?? ''),
		delayIcon: String(s.delayIcon ?? ''),
		delayStatus: String(s.delayStatus ?? ''),
		delayReason: String(s.delayReason ?? ''),
		delayMinute: String(s.delayMinute ?? ''),
		delayDirection: String(s.delayDirection ?? ''),
		delayFromStation: String(s.delayFromStation ?? ''),
		delayToStation: String(s.delayToStation ?? ''),
		delayDetailText: String(s.delayDetailText ?? ''),
	};
};

const line = (l: Any): Line => ({
	ekitanId: str(l.ekitanId),
	jrId: str(l.jrId),
	name: String(l.name ?? ''),
	railKind: str(l.railKind),
	corporationName: str(l.corporationName),
	boundFor: str(l.boundFor),
	trainDirection: str(l.trainDirection),
	from: point(l.from) as Point,
	to: point(l.to) as Point,
	viaList: Array.isArray(l.viaList)
		? l.viaList.map((s: Any) => ({ code: String(s.code ?? ''), name: String(s.name ?? '') }))
		: [],
	color: str(l.color),
	iconName: str(l.iconName),
	timeOnBoard: str(l.timeOnBoard),
	distance: str(l.distance),
	price: l.price?.fare
		? {
				fare: {
					normal: String(l.price.fare.normal ?? ''),
					ic: String(l.price.fare.ic ?? ''),
				},
			}
		: null,
	serviceStatus: serviceStatus(l.serviceStatus),
	hasServiceStatus: Boolean(l.hasServiceStatus),
	isPaidExpress: Boolean(l.isPaidExpress),
	tripCode: str(l.tripCode),
	trip: l.trip ?? null,
});

export const slimRoute = (r: Route): Route => ({
	accuracy: r.accuracy
		? { hour: String(r.accuracy.hour), min: String(r.accuracy.min) }
		: null,
	fare: str(r.fare),
	fareIc: str(r.fareIc),
	transferCount: str(r.transferCount),
	distance: str(r.distance),
	lines: (r.lines ?? []).map(line),
});
