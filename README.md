# jreast

JR東日本アプリが使っている HTTP API の非公式な仕様と、そのクライアント実装。

利用は自己責任で。

[![技術者倫理 遵守済み](https://img.shields.io/badge/%E6%8A%80%E8%A1%93%E8%80%85%E5%80%AB%E7%90%86-%E9%81%B5%E5%AE%88%E6%B8%88%E3%81%BF-0a0a0a?style=for-the-badge&labelColor=ffffff)](https://技術者倫理.com)

## 構成

```
spec/            OpenAPI 3.1 と実レスポンス例
tools/probe.sh   curl で叩くためのスクリプト
packages/core/   型・JRクライアント・検索の集約
api/             集約 API サーバ（Hono / Bun）
web/             ビューア（SvelteKit）
```

## 動かす

```sh
bun install
bun run dev:api   # http://localhost:8787
bun run dev:web   # http://localhost:5174
```

```sh
tools/probe.sh list
tools/probe.sh station-suggest 東京
tools/probe.sh nearest 35.681236 139.767125
```

## API

| エンドポイント | 内容 |
|---|---|
| `GET /v1/routes?from=&to=&date=yyyyMMdd&time=HHmm` | 経路検索。既定は上流1回の結果を整形して返す |
| `GET /v1/suggest?keyword=` | 駅・バス停・POI の候補 |
| `GET /v1/trip?tripCode=&engineVersion=&fromCode=&toCode=` | 列車の走行位置 |
| `GET /v1/proxy?url=` | デバッグ用プロキシ（許可ホストのみ） |

`/v1/routes` は既定ではプロキシに近い動きで、これらを付けたときだけ拡張される。

| パラメータ | 内容 |
|---|---|
| `parallel=1` | 出発時刻を10通り並列に引いて候補を広げる |
| `twoPass=1` | 到着基準でもう一度引いて、より早く着く便を拾う |
| `slim=1` | 画面が使う項目だけに間引く（1経路 9.6KB → 3〜4.5KB） |
| `realtime=1` | 列車の現在位置を付与（「到着済み」表示用） |
| `timings=1` | `x-timing` ヘッダに内訳（p1 / p2 / search / attach） |

ブラウザから `com/api` は直接叩けない（CORS なし）ので、web は `/api/*` のサーバルート経由でプロキシしている。

## 必須ヘッダ

`/com/api/*` と `/blob/production/*` はこの4つが無いと 404 を返す。アプリの OkHttp Interceptor が全リクエストに付けている。

```
Platform: android
Application-Identifier: jp.co.jreast
Client-Version: 1045          # versionCode: 3.9.6=1036, 3.9.12=1045
X-Yamachan-Version: 19        # 3.9.6=18, 3.9.12=19
```

```sh
CLIENT_VERSION=1036 YAMACHAN_VERSION=18 tools/probe.sh routes 22828 22741
```

## メモ

- 駅IDは `valStationId`（東京 = 22828、新宿 = 22741）
- 走行位置の `screenCode` は `/com/api/trainlocation/lines` が返す値で、`jrId` ではない。山手線（`68`）だけは別系統の version.json を使う
