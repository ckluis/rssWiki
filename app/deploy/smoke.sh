#!/usr/bin/env bash
# Starts the built image (rsswiki:latest) the way compose.yaml does, follows a
# small feed on the same network, and checks that its articles become a topic.
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=rsswiki-smoke
export RSSWIKI_OWNER_TOKEN=smoke-owner MCP_TOKEN=smoke-mcp RSSWIKI_ALLOW_PRIVATE_HOSTS=1
WIKI=http://localhost:44199
MCP=http://localhost:44200/mcp

finish() {
  code=$?
  [ $code -eq 0 ] || docker compose --profile mcp logs --tail 50
  docker rm -f rsswiki-smoke-site >/dev/null 2>&1 || true
  docker compose --profile mcp down --volumes >/dev/null 2>&1 || true
  exit $code
}
trap finish EXIT

fail() { echo "FAILED: $1"; exit 1; }

echo "refuses to start without an owner token"
if docker run --rm -e RSSWIKI_OWNER_TOKEN= rsswiki:latest >/dev/null 2>&1; then fail "it started"; fi

echo "starts and turns healthy"
docker compose --profile mcp up -d --no-build --wait wiki
docker compose --profile mcp up -d --no-build mcp

docker run -d --name rsswiki-smoke-site --network rsswiki-smoke_default --network-alias harbour.test rsswiki:latest node -e "
  let p = 'The harbour council met on a rainy evening and agreed to look at the ferry plan again once the figures are in. '
  let page = (n) => '<title>Ferry story ' + n + '</title><article><h1>Ferry story ' + n + '</h1><p>' + p.repeat(3) + 'The boats belong to Tern Ferries. A manager at Tern Ferries was pleased with part ' + n + ' of the plan.</p></article>'
  let item = (n) => '<item><title>Ferry story ' + n + '</title><link>http://harbour.test/' + n + '</link></item>'
  require('http').createServer((q, r) => {
    let feed = q.url === '/feed.xml'
    r.setHeader('content-type', feed ? 'application/rss+xml' : 'text/html')
    r.end(feed ? '<rss version=\"2.0\"><channel><title>Harbour Log</title><link>http://harbour.test/</link>' + [1, 2, 3].map(item) + '</channel></rss>' : page(q.url.slice(1)))
  }).listen(80)" >/dev/null

echo "visitors can't add a source"
code=$(curl -s -o /dev/null -w '%{http_code}' -d url=http://harbour.test/feed.xml $WIKI/sources)
[ "$code" = 403 ] || [ "$code" = 401 ] || fail "got $code"

echo "the owner can, and its articles arrive"
curl -fsS -o /dev/null -H "x-owner-token: $RSSWIKI_OWNER_TOKEN" -d url=http://harbour.test/feed.xml $WIKI/sources
for _ in $(seq 30); do
  curl -fsS "$WIKI/search?q=Tern+Ferries" | grep -q 'Ferry story 1' && break
  sleep 1
done
curl -fsS "$WIKI/search?q=Tern+Ferries" | grep -q 'Ferry story 1' || fail "no articles after 30 seconds"
curl -fsS $WIKI/topics | grep -q 'Tern Ferries' || fail "no topic"

echo "every page answers"
for page in / /sources /queue /topics /wiki /search /owner; do
  curl -fsS -o /dev/null "$WIKI$page" || fail "$page"
done

echo "agents can search it, with the token only"
ask='{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"wiki_search","arguments":{"q":"Tern Ferries"}}}'
mcp() { curl -s -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' "$@" -d "$ask" $MCP; }
mcp -H "authorization: Bearer $MCP_TOKEN" | grep -q 'Ferry story' || fail "no answer"
mcp | grep -q unauthorized || fail "answered without a token"

echo "articles survive a restart, and it stops promptly"
start=$(date +%s)
docker compose restart wiki >/dev/null 2>&1
[ $(($(date +%s) - start)) -lt 9 ] || fail "took too long to stop"
docker compose up -d --no-build --wait wiki >/dev/null 2>&1
curl -fsS "$WIKI/search?q=Tern+Ferries" | grep -q 'Ferry story 1' || fail "articles are gone"

echo "all good"
