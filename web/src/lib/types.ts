// `/com/api` のレスポンス型。アプリの実レスポンスから起こしたもの。

export type Station = {
	valStationId: string;
	stationName: string;
};

export type Suggestion = {
	items: Station[];
};

export type Point = {
	code: string;
	name: string;
	accuracy: { hour: string; min: string } | null;
	platform: { number: string | null; plannedNumber: string | null } | null;
	platformName: string | null;
	jrStationId: string | null;
	hasStationInfo: boolean;
	viaTimetable: {
		departure: { date: string; onTimeDate: string | null } | null;
		arrival: { date: string; onTimeDate: string | null } | null;
	} | null;
};

export type ServiceStatus = {
	infoDate: string;
	delayIcon: string;
	delayStatus: string;
	delayReason: string;
	delayMinute: string;
	delayDirection: string;
	delayFromStation: string;
	delayToStation: string;
	delayDetailText: string;
};

export type Line = {
	ekitanId: string | null;
	jrId: string | null;
	name: string;
	railKind: string | null;
	corporationName: string | null;
	boundFor: string | null;
	trainDirection: string | null;
	from: Point;
	to: Point;
	viaList: { code: string; name: string }[];
	color: string | null;
	iconName: string | null;
	timeOnBoard: string | null;
	distance: string | null;
	price: { fare: { normal: string; ic: string } } | null;
	serviceStatus: ServiceStatus | null;
	hasServiceStatus: boolean;
	isPaidExpress: boolean;
};

export type Route = {
	accuracy: { hour: string; min: string } | null;
	fare: string | null;
	fareIc: string | null;
	transferCount: string | null;
	distance: string | null;
	lines: Line[];
};

export type RoutesResponse = {
	engineVersion?: string;
	needsTeikiUpdate?: boolean;
	opStatuses?: unknown[];
	realtimeUpdatedTime?: string | null;
	serializeData?: unknown;
	routes: Route[];
};

export type TrainLocationLine = {
	screenCode: string;
	lineColor: string | null;
	iconName: string | null;
	lineName: string;
	section: string | null;
	siteUrl: string | null;
	storeUrl: string | null;
	openType: string | null;
};
