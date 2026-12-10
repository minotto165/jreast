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
web/                  ビューア（SvelteKit + Tailwind、3機能）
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

`com/api` はブラウザから直接叩けない（CORS ヘッダなし）ので、ビューアは `/api` のサーバルート経由でプロキシする。

## 実装済みの機能

ビューアの3タブはすべて実データで動く。

| 機能 | 取得元 | 実装 |
|---|---|---|
| 乗り換え案内 | Yahoo!乗換案内（HTML をサーバ側でパース） | `web/src/routes/api/route/+server.ts` |
| 運行情報 | doko-train.jp `trainstatus/lines_status.json` | `web/src/routes/api/dokotrain/+server.ts` |
| 走行位置 | doko-train.jp `diagram/line/{id}.json` を現在時刻で走査 | `web/src/lib/dokotrain.ts` の `positionsAt()` |

### なぜアプリ本体の API を使わないか

`mix/routes`（乗り換え）は GET で 404、`trainlocation/lines`（走行位置）は常に 400、
`getresource`（走行位置の地図データ）は Front Door のホスト全体が 403 で、いずれもアプリと
同じリクエストを投げても通らない。詳細と試したことは `notes/api-investigation.md` にある。
そのため、公開されている同等のデータソースに切り替えた。

- 運行情報・走行位置: 「どこトレ」こと doko-train.jp の静的 JSON。認証も署名も要らない。
  JR東の在来線各路線（山手線は対象外）をカバーする。
- 乗り換え: Yahoo!乗換案内の検索結果ページ。駅名だけで動く。

### doko-train.jp の主な JSON

```
/json/line/dokotrain_line_master.json      路線マスター
/json/trainstatus/lines_status.json        路線ごとの運行状況
/json/trainstatus/train_info.json          遅延の詳細
/json/diagram/line/{LINE_dokotrain_ID}.json 列車ダイヤ（SDL に各駅の STA_TM/STD_TM）
/json/line/{LINE_dokotrain_ID}.json        駅リスト
```

`SDL[].STA_TM` `STD_TM` は UNIX 秒なので、現在時刻と比べるだけで「どの駅に停車中か」
「どの駅間を走行中か」が分かる。

## メモ

- 駅IDは `valStationId`（東京 = 22828、新宿 = 22741）。
- 走行位置系は配信元が3系統に分かれている。`spec/openapi.yaml` の該当箇所を参照。
- クエリの正確な形式・必須ヘッダ・実サーバでの挙動は `notes/api-investigation.md` にまとめてある。

## 現状（2026-12）

| エンドポイント | 状態 |
|---|---|
| `/com/api/mix/realtimeTargetLines` | 200（実データ取得可） |
| `/com/api/stationsearch/searchStations` | 200 |
| `/com/api/stationinfo/suggestion` | 200 |
| `/com/api/mix/routes` 系 | GET 404（ルートは存在、POST は 405） |
| `/com/api/trainlocation/lines` | 常に 400（クエリを評価していない） |
| `/api/getresource`（Front Door） | 403（WAF） |

