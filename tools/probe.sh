#!/usr/bin/env bash
# 実サーバを叩いて挙動を確認するための薄いラッパ。
set -euo pipefail

API="https://jreapp-apgw.cloudrail.jp/com/api"
BLOB="https://jreapp-apgw.cloudrail.jp/blob/production"

usage() {
  cat <<'EOF'
usage: probe.sh <command> [args]

  list
  station-suggest <keyword>
  station-info <stationId>
  nearest <lat> <lon>
  nearest-lines <lat> <lon>
  routes <fromStationId> <toStationId> [date] [time]
  trainlocation-lines <stationId> [targetOs]
  blob <path>
EOF
}

cmd="${1:-}"
shift || true

case "$cmd" in
  list)
    sed -n 's/^  \(\/[^:]*\):$/  \1/p' "$(dirname "$0")/../spec/openapi.yaml"
    ;;
  station-suggest)
    curl -sG "$API/stationinfo/suggestion" --data-urlencode "keyword=$1"
    ;;
  station-info)
    curl -sG "$API/stationinfo" --data-urlencode "stationId=$1"
    ;;
  nearest)
    curl -sG "$API/stationsearch/searchStations" --data-urlencode "lat=$1" --data-urlencode "lon=$2"
    ;;
  nearest-lines)
    curl -sG "$API/stationsearch/search" --data-urlencode "lat=$1" --data-urlencode "lon=$2"
    ;;
  routes)
    curl -sG "$API/mix/routes" \
      --data-urlencode "from=$1" --data-urlencode "to=$2" \
      --data-urlencode "date=${3:-}" --data-urlencode "time=${4:-}" \
      -w '\nHTTP %{http_code}\n'
    ;;
  trainlocation-lines)
    curl -sG "$API/trainlocation/lines" \
      --data-urlencode "valStationId=$1" --data-urlencode "targetOs=${2:-1}" \
      -w '\nHTTP %{http_code}\n'
    ;;
  blob)
    curl -s "$BLOB/$1" -w '\nHTTP %{http_code}\n'
    ;;
  *)
    usage
    exit 1
    ;;
esac

# doko-train.jp（どこトレ）の公開 JSON
DOKOTRAIN=${DOKOTRAIN:-https://doko-train.jp/json}
case "${1:-}" in
  dk-lines)    curl -s "$DOKOTRAIN/line/dokotrain_line_master.json" ;;
  dk-status)   curl -s "$DOKOTRAIN/trainstatus/lines_status.json" ;;
  dk-diagram)  curl -s "$DOKOTRAIN/diagram/line/${2:?line dokotrain id}.json" ;;
esac
