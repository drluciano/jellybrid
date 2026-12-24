#!/bin/sh
set -eu
for value in "${JELLYFIN_URL:-}" "${REMUX_URL:-}"; do
  [ -z "$value" ] && continue
  case "$value" in *[!a-zA-Z0-9/.:-]*) echo 'Invalid backend hostname' >&2; exit 1;; esac
  echo "$value" | grep -Eq '^https?://[[:alnum:].-]+(:[0-9]{1,5})?/?$' || {
    echo 'Use an HTTP(S) origin without a path or credentials' >&2
    exit 1
  }
done
downloads=false
if [ "${JELLYBRID_DOWNLOADS:-}" = true ]; then downloads=true; fi
discover=false
if [ "${JELLYBRID_DISCOVER:-}" = true ]; then discover=true; fi
printf 'window.JELLYBRID_SERVERS={"jellyfin":"%s","remux":"%s","downloads":%s,"discover":%s};\n' "${JELLYFIN_URL:-}" "${REMUX_URL:-}" "$downloads" "$discover" > /usr/share/nginx/html/servers.js
