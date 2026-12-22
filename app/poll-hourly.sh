#!/bin/zsh
# Hourly rssWiki poll (called by the com.rsswiki.poll LaunchAgent).
# Rebuilds the plain-JS bundle first: the remix/node-tsx loader hangs when
# spawned by launchd, so the timer runs precompiled output instead.
# Settings (RSSWIKI_DOMAIN, RSSWIKI_DB) come from .env.
set -u
cd "$(dirname "$0")" || exit 1
NODE=$(command -v node || echo /opt/homebrew/bin/node) # launchd has a bare PATH
run() { # script args...
  ./node_modules/.bin/esbuild "$1" --bundle --platform=node --format=esm --out-extension:.js=.mjs --outdir=tmp --log-level=warning || return 1
  local out=tmp/$(basename "$1" .ts).mjs
  shift
  "$NODE" --env-file-if-exists=.env "$out" "$@"
}
run app/scripts/poll-feeds.ts
