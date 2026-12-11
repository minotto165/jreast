# jreast

JR東日本アプリ（Android）が利用している HTTP API の仕様をまとめたリポジトリ。

非公式・非公開 API を対象にしている。仕様は予告なく変わるし、利用条件は各自で確認すること。

## 構成

```
spec/
  openapi.yaml        エンドポイント仕様（OpenAPI 3.1）
  samples/            実際のレスポンス例
tools/
  probe.sh            curl で叩いて確認するためのスクリプト
web/                  確認用ビューア（SvelteKit + Tailwind）
```

## 使い方

```sh
# spec の一覧
tools/probe.sh list

# 駅名から駅IDを引く
tools/probe.sh station-suggest 東京

# 現在地から最寄り駅
tools/probe.sh nearest 35.681236 139.767125
```

ビューア:

```sh
cd web
bun install
bun run dev
```

`com/api` はブラウザから直接叩けない（CORS ヘッダなし）ので、ビューアはサーバルート経由でプロキシする。
必須ヘッダもサーバ側で付与している（`web/src/lib/server/jreast.ts`）。

### 画面

- `/` — 乗り換え案内。駅名の候補から選んで検索し、経路・運賃・区間を表示する
- `/trainlocation` — 走行位置。駅を選び、路線を選ぶと駅間ごとの列車を縦の路線図で表示する
- `/api/suggest?keyword=` — 駅名候補
- `/api/routes?from=&to=&date=yyyyMMdd&time=HHmm` — 経路検索（`/com/api/mix/routes` のプロキシ）
- `/api/trainlocation/lines?stationId=` — 走行位置の対象路線（`/com/api/trainlocation/lines` のプロキシ）
- `/api/trainlocation/train?screenCode=` — 走行位置本体（`blob/staging/trainLocation/...` を取得して正規化）
- `/api/raw?url=` — 任意の URL をそのまま返すデバッグ用

## 必須ヘッダ

`/com/api/*` と `/blob/production/*` は次の 4 ヘッダが無いと **404** を返す。
アプリの OkHttp Interceptor が全リクエストに付けている（3.9.6 `nz5`/`mz5`、3.9.12 `sz6`）。

```
Platform: android
Application-Identifier: jp.co.jreast
Client-Version: 1045          # versionCode: 3.9.6=1036, 3.9.12=1045
X-Yamachan-Version: 19        # 3.9.6=18, 3.9.12=19
```

`tools/probe.sh` は最初から付与している。別のバージョンを試すときは環境変数で:

```sh
CLIENT_VERSION=1036 YAMACHAN_VERSION=18 tools/probe.sh routes 22828 22741
```

## メモ

- 駅IDは `valStationId`（東京 = 22828、新宿 = 22741）。
- 走行位置の実データは `blob/staging/trainLocation/` にある。`jrelines/version/version.json` が
  `transaction.current.url`（例 `jrelines/transaction/2.0.0/`）を返すので、
  `trainLocation/{transactionUrl}train_{screenCode}.json` を組み立てる。
  `screenCode` は `/com/api/trainlocation/lines` の値で、**jrId ではない**。
  山手線（`68`）だけは `yamanote/version/version.json` を使う。
- 走行位置系は配信元が3系統に分かれている。`spec/openapi.yaml` の該当箇所を参照。
- クエリの正確な形式・必須ヘッダ・実サーバでの挙動は `notes/api-investigation.md` にまとめてある。

## 現状（2026-12）

| エンドポイント | 状態 |
|---|---|
| `/com/api/mix/realtimeTargetLines` | 200（実データ取得可） |
| `/com/api/stationsearch/searchStations` | 200 |
| `/com/api/stationinfo/suggestion` | 200 |
| `/com/api/mix/routes` 系 | 200（4 ヘッダ付き） |
| `/com/api/itsmo/suggestions` | 200（バス停は `type=routePoints,normalBus,expressBus`） |
| `/com/api/trainlocation/lines` | 200（`valStationId` 必須） |
| `/blob/staging/trainLocation/*` | 200（走行位置の実データ。production 側の `trainLocation/` は 404） |
| `/api/getresource`（Front Door） | 403（WAF でブロック） |

