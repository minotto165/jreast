export const API_BASE = 'https://jreapp-apgw.cloudrail.jp/com/api';

export type Param = {
	name: string;
	label: string;
	value?: string;
	required?: boolean;
};

export type Endpoint = {
	name: string;
	path: string;
	summary: string;
	params: Param[];
	verified: boolean;
};

export const endpoints: Endpoint[] = [
	{
		name: '駅名検索',
		path: '/stationinfo/suggestion',
		summary: 'キーワードから駅の候補を返す',
		params: [{ name: 'keyword', label: '駅名', value: '東京', required: true }],
		verified: true
	},
	{
		name: '最寄り駅',
		path: '/stationsearch/searchStations',
		summary: '緯度経度から最寄り駅を返す',
		params: [
			{ name: 'lat', label: '緯度', value: '35.681236', required: true },
			{ name: 'lon', label: '経度', value: '139.767125', required: true }
		],
		verified: true
	},
	{
		name: '路線ごとの最寄り駅',
		path: '/stationsearch/search',
		summary: '路線IDをキーに最寄り駅IDを返す',
		params: [
			{ name: 'lat', label: '緯度', value: '35.681236', required: true },
			{ name: 'lon', label: '経度', value: '139.767125', required: true }
		],
		verified: true
	},
	{
		name: '乗り換え案内',
		path: '/mix/routes',
		summary: '必須パラメータの条件は未確定',
		params: [
			{ name: 'from', label: '出発駅ID', value: '22828', required: true },
			{ name: 'to', label: '到着駅ID', value: '22741', required: true },
			{ name: 'date', label: '日付', value: '2026-12-11' },
			{ name: 'time', label: '時刻', value: '10:00' }
		],
		verified: false
	},
	{
		name: '走行位置の対象路線',
		path: '/trainlocation/lines',
		summary: '表示できる路線の一覧',
		params: [
			{ name: 'valStationId', label: '駅ID', value: '22828', required: true },
			{ name: 'targetOs', label: 'OS', value: '1', required: true }
		],
		verified: false
	}
];
