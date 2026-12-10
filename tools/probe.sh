#!/usr/bin/env bash
# 実サーバを叩いて挙動を確認するための薄いラッパ。
#
# 重要: /com/api/* と /blob/production/* は次の 4 ヘッダが無いと 404 を返す。
#   Platform: android
#   Application-Identifier: jp.co.jreast
#   Client-Version: <versionCode>      (3.9.6=1036, 3.9.12=1045)
#   X-Yamachan-Version: <n>            (3.9.6=18,  3.9.12=19)
# 実装はアプリ内の OkHttp Interceptor（3.9.6: nz5/mz5, 3.9.12: sz6）。
set -euo pipefail

API="https://jreapp-apgw.cloudrail.jp/com/api"
BLOB="https://jreapp-apgw.cloudrail.jp/blob/production"
FD="https://FrontDoorEndPoint01-fheefececgbugmbf.z01.azurefd.net/api"

CLIENT_VERSION="${CLIENT_VERSION:-1045}"
YAMACHAN_VERSION="${YAMACHAN_VERSION:-19}"

H=(
  -H "Platform: android"
  -H "Application-Identifier: jp.co.jreast"
  -H "Client-Version: $CLIENT_VERSION"
  -H "X-Yamachan-Version: $YAMACHAN_VERSION"
)

usage() {
  cat <<'EOF'
usage: probe.sh <command> [args]

  list
  station-suggest <keyword>
  station-info <stationId>
  nearest <lat> <lon>
  nearest-lines <lat> <lon>
  routes <fromStationId> <toStationId> [date:yyyyMMdd] [time:HHmm] [--realtime]
  trainlocation-lines <stationId> [targetOs]
  config
  blob <path>
  resource <name>      # Front Door 経由（Imperva が curl を 403 で落とす場合あり）
EOF
}

cmd="${1:-}"
shift || true

case "$cmd" in
  list)
    sed -n 's/^  \(\/[^:]*\):$/  \1/p' "$(dirname "$0")/../spec/openapi.yaml"
    ;;
  station-suggest)
    curl -sG "${H[@]}" "$API/stationinfo/suggestion" --data-urlencode "keyword=$1"
    ;;
  station-info)
    curl -sG "${H[@]}" "$API/stationinfo" --data-urlencode "stationId=$1"
    ;;
  nearest)
    curl -sG "${H[@]}" "$API/stationsearch/searchStations" --data-urlencode "lat=$1" --data-urlencode "lon=$2"
    ;;
  nearest-lines)
    curl -sG "${H[@]}" "$API/stationsearch/search" --data-urlencode "lat=$1" --data-urlencode "lon=$2"
    ;;
  routes)
    # アプリと同じ既定値で全パラメータを送る
    date="${3:-$(date +%Y%m%d)}"
    time="${4:-$(date +%H%M)}"
    hashed="${HASHED_USER_ID:-D41D8CD98F00B204E9800998ECF8427E}"  # MD5("") の大文字 hex
    path="mix/routes"
    [[ "${5:-}" == "--realtime" ]] && path="mix/routes/realtime"
    curl -sG "${H[@]}" "$API/$path" \
      --data-urlencode "from=$1" --data-urlencode "to=$2" \
      --data-urlencode "fromName=" --data-urlencode "fromType=station" \
      --data-urlencode "toName=" --data-urlencode "toType=station" \
      --data-urlencode "date=$date" --data-urlencode "time=$time" \
      --data-urlencode "departureOrArrival=0" \
      --data-urlencode "departureOrArrivalForPriority=0" \
      --data-urlencode "hashedUserId=$hashed" \
      --data-urlencode "useValOpStatus=true" \
      --data-urlencode "shinkansen=true" --data-urlencode "shinkansenNozomi=true" \
      --data-urlencode "expressTrain=true" \
      --data-urlencode "normalbus=true" --data-urlencode "expressbus=true" \
      --data-urlencode "plane=true" --data-urlencode "ship=true" \
      --data-urlencode "taxi=false" --data-urlencode "shareCycle=false" \
      --data-urlencode "fare=0" --data-urlencode "transferTime=0" \
      -w '\nHTTP %{http_code}\n'
    ;;
  trainlocation-lines)
    curl -sG "${H[@]}" "$API/trainlocation/lines" \
      --data-urlencode "valStationId=$1" --data-urlencode "targetOs=${2:-1}" \
      -w '\nHTTP %{http_code}\n'
    ;;
  config)
    curl -s "${H[@]}" "$BLOB/jreappConfig.json" -w '\nHTTP %{http_code}\n'
    ;;
  blob)
    curl -s "${H[@]}" "$BLOB/$1" -w '\nHTTP %{http_code}\n'
    ;;
  resource)
    curl -sG "${H[@]}" -H "User-ID: 0" -H "User-Agent: okhttp/5.4.0" \
      "$FD/getresource" --data-urlencode "name=$1" -w '\nHTTP %{http_code}\n'
    ;;
  *)
    usage
    exit 1
    ;;
esac
