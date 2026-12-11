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

// ---- 走行位置（trainlocation） ----

export type TrainLocationVersions = {
	screenDefMaster?: { current?: { version: string; url: string } };
	transaction?: { current?: { version: string; url: string } };
	[key: string]: unknown;
};

export type TrainLocationTile = {
	type: string;
	tileId: string;
	definition?: {
		stationName?: { ja: string };
		stationCode?: number;
		stationNumberings?: { string: string; materialCode?: string }[];
		threeLetterCodes?: { string: string }[];
	};
};

export type TrainLocationScreenDef = {
	screenDef: {
		screenCode: string;
		infoType?: string;
		screenHeader?: { screenName?: { ja: string }; lineColorCode?: string };
		directionLabel?: { header?: { ja: string }; footer?: { ja: string } };
		tiles: TrainLocationTile[];
	};
};

export type TrainLocationTrain = {
	infoType?: string;
	trainNo: string;
	delayMinute?: { value: number; valid: boolean; significantDelay?: { flag: boolean } };
	cars?: { value: number; valid: boolean };
	type?: { fullName?: { ja: string }; abbreviated?: { ja: string }; valid?: boolean };
	organizationBasicInfo?: {
		lineCode?: number;
		lineColorCode?: string;
		lineName?: { ja: string };
		destination?: { fullName?: { ja: string }; abbreviated?: { ja: string }; valid?: boolean };
	}[];
};

export type TrainLane = {
	lane1?: { trains?: TrainLocationTrain[] };
	lane2?: { trains?: TrainLocationTrain[] };
};

export type TrainLocationInfoEntry = {
	tileId: string;
	rightSide?: TrainLane;
	leftSide?: TrainLane;
	innerCircle?: TrainLane;
	outerCircle?: TrainLane;
};

export type TrainLocationData = {
	screenCode: string;
	dateTime?: string;
	trainInfo: TrainLocationInfoEntry[];
};

/** UI が必要とする形に正規化した走行位置 */
export type TrainLocationView = {
	screenCode: string;
	lineName: string;
	lineColor: string;
	dateTime: string | null;
	direction: { header: string | null; footer: string | null };
	tiles: {
		tileId: string;
		kind: 'station' | 'between';
		stationName: string | null;
		stationNumbering: string | null;
	}[];
	trains: {
		tileId: string;
		side: string;
		sideLabel: string;
		trainNo: string;
		type: string;
		destination: string;
		lineName: string;
		delay: number;
		cars: number | null;
	}[];
};
