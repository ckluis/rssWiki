#!/bin/zsh
# Hourly rssWiki queue drain (called by the com.rsswiki.drain LaunchAgent).
# Processes queued article URLs into full ingests, then refreshes stats.
# Same bundle pattern and settings as poll-hourly.sh.
set -u
cd "$(dirname "$0")" || exit 1
NODE=$(command -v node || echo /opt/homebrew/bin/node) # launchd has a bare PATH
run() { # script args...
  ./node_modules/.bin/esbuild "$1" --bundle --platform=node --format=esm --out-extension:.js=.mjs --outdir=tmp --log-level=warning || return 1
  local out=tmp/$(basename "$1" .ts).mjs
  shift
  "$NODE" --env-file-if-exists=.env "$out" "$@"
}
run app/scripts/process-queue.ts --limit=200
