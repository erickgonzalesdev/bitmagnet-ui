#!/bin/sh
set -eu

public_port="${PORT:-8080}"
export BITMAGNET_UI_PORT="${BITMAGNET_API_PORT:-8081}"
export PANEL_API_ORIGIN="${PANEL_API_ORIGIN:-http://127.0.0.1:${BITMAGNET_UI_PORT}}"
export HOSTNAME="${HOSTNAME:-0.0.0.0}"

unset PORT
bitmagnet-ui &
api_pid=$!

PORT="$public_port" node /app/next/panel/server.js &
web_pid=$!

trap 'kill "$api_pid" "$web_pid" 2>/dev/null || true' TERM INT

while kill -0 "$api_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null; do
	sleep 1
done
kill "$api_pid" "$web_pid" 2>/dev/null || true
wait "$api_pid" 2>/dev/null || true
wait "$web_pid" 2>/dev/null || true
