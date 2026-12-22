// rssWiki MCP server: let any agent read (and drain) the personal wiki.
//
// stdio (local opencode):
//   RSSWIKI_DB=./db/rsswiki.db node --import remix/node-tsx app/mcp/server.ts
//   { "mcp": { "rsswiki": { "type": "local",
//     "command": ["node", "--import", "remix/node-tsx", "app/mcp/server.ts"],
//     "cwd": "/path/to/rssWiki/app",
//     "environment": { "RSSWIKI_DB": "./db/rsswiki.db" } } } }
//
// Streamable HTTP (drive the droplet remotely through your own subscription):
//   MCP_TRANSPORT=http MCP_PORT=44200 MCP_TOKEN=<secret> RSSWIKI_DB=/data/rsswiki.db \
//     node --import remix/node-tsx app/mcp/server.ts
//   { "mcp": { "rsswiki": { "type": "remote",
//     "url": "https://wiki.example.com/mcp",
//     "oauth": false,
//     "headers": { "Authorization": "Bearer <secret>" } } } }
// HTTP mode REFUSES to start without MCP_TOKEN — never expose this unauthenticated.

import { timingSafeEqual } from 'node:crypto'
import * as http from 'node:http'

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

import { db, ready } from '../data/db.ts'
import {
  allTags,
  getArticle,
  getTopic,
  listArticlesWithTags,
  searchArticles,
  searchTopics,
} from '../data/queries.ts'
import { listSources } from '../data/queries.ts'
import { listPending, processQueue, queueStats } from '../data/queue.ts'
import { evaluateAndEnact } from '../data/source-eval.ts'
import { sourceSuggestions } from '../data/schema.ts'

await ready()

const SERVER_VERSION = '0.3.0'

// Factory, not a singleton: Streamable HTTP (stateless) builds one server
// per request, so reconnects and parallel clients never hit
// "already initialized". stdio builds one and holds it.
function buildServer(): McpServer {
  let server = new McpServer({ name: 'rsswiki', version: SERVER_VERSION })

server.tool(
  'wiki_search',
  'Full-text + topical search over the personal wiki. Returns ranked articles and ontology topics.',
  { q: z.string().describe('Query string. Prefix with # for topics-only.'), scope: z.enum(['all', 'topics']).default('all') },
  async ({ q, scope }) => {
    let query = scope === 'topics' && q.startsWith('#') ? q.slice(1) : q
    let articles = scope === 'topics' ? [] : await searchArticles(db, query)
    let topics = await searchTopics(db, query)
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ articles: articles.slice(0, 10), topics: topics.slice(0, 10) }, null, 2),
        },
      ],
    }
  },
)

server.tool(
  'wiki_article',
  'Read one compiled wiki article: summary, body excerpt, topical tags, derived claims, relations, and the original URL.',
  { id: z.string().describe('Stable article id, e.g. fed-holds-rates') },
  async ({ id }) => {
    let found = await getArticle(db, id)
    if (!found) return { content: [{ type: 'text' as const, text: `not found: ${id}` }], isError: true }
    let a = found.article as { headline: string; summary: string | null; body_text: string | null; url_canonical: string }
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              id,
              headline: a.headline,
              summary: a.summary,
              body_excerpt: (a.body_text ?? '').slice(0, 2000),
              url_canonical: a.url_canonical,
              source: found.sourceName,
              tags: found.tags,
              claims: found.claims,
              related: found.related,
            },
            null,
            2,
          ),
        },
      ],
    }
  },
)

server.tool(
  'wiki_topics',
  'List the personal ontology: every concept with kind and article coverage, ranked.',
  {},
  async () => ({
    content: [{ type: 'text' as const, text: JSON.stringify(await allTags(db), null, 2) }],
  }),
)

server.tool(
  'wiki_topic',
  'Open one ontology concept: definition, broader/narrower hierarchy, co-occurring topics, ranked articles.',
  { label: z.string().describe('Topic label, e.g. "solar power"') },
  async ({ label }) => {
    let topic = await getTopic(db, label)
    if (!topic) return { content: [{ type: 'text' as const, text: `not found: ${label}` }], isError: true }
    return { content: [{ type: 'text' as const, text: JSON.stringify(topic, null, 2) }] }
  },
)

server.tool(
  'wiki_sources',
  'List subscribed sources with mode (page/site/feeds) and ingested article counts.',
  {},
  async () => {
    let rows = await listSources(db)
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            rows.map((r) => {
              let s = r as { id: number; name: string; homepage: string; feed_url: string | null; ingest_mode: string }
              return s
            }),
            null,
            2,
          ),
        },
      ],
    }
  },
)

server.tool(
  'wiki_recent',
  'Latest compiled articles with their top topical tags.',
  { limit: z.number().min(1).max(25).default(10) },
  async ({ limit }) => {
    let items = await listArticlesWithTags(db, { limit, offset: 0 })
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            items.map((i) => ({ id: (i.article as { id: string }).id, headline: (i.article as { headline: string }).headline, tags: i.tags })),
            null,
            2,
          ),
        },
      ],
    }
  },
)

server.tool(
  'queue_status',
  'Ingest work queue: counts by status plus the oldest pending items. Feed checks fill it and the server reads it on its own; queue_process reads some right away.',
  { limit: z.number().min(1).max(25).default(10) },
  async ({ limit }) => {
    let stats = await queueStats(db)
    let oldest = (await listPending(db, limit)).map((i) => ({ id: i.id, title: i.title, url: i.url, attempts: i.attempts }))
    return {
      content: [{ type: 'text' as const, text: JSON.stringify({ ...stats, oldest }, null, 2) }],
    }
  },
)

server.tool(
  'queue_process',
  'Drain the ingest queue: fetch bodies, derive entities/claims/tags, refresh the graph cache. Returns per-run counts.',
  { limit: z.number().min(1).max(25).default(10), retryFailed: z.boolean().default(false) },
    async ({ limit, retryFailed }) => {
      let stats = await processQueue(db, limit, retryFailed)
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(stats, null, 2) }],
      }
    },
  )

server.tool(
  'source_pending',
  'Public URL suggestions awaiting review (status pending). Part of the fresh-session loop: evaluate each with source_evaluate.',
  {},
  async () => {
    let rows = (await db.findMany(sourceSuggestions, {})) as Array<{ id: number; url: string; name: string | null; status: string; created_at: number }>
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            rows
              .filter((r) => r.status === 'pending')
              .sort((a, b) => a.created_at - b.created_at)
              .map((r) => ({ id: r.id, url: r.url, name: r.name })),
            null,
            2,
          ),
        },
      ],
    }
  },
)

server.tool(
  'source_evaluate',
  'Evaluate one pending suggestion for permanent ingestion: SSRF-safe fetch, feed health, duplication check. On pass, creates the subscription; on fail, records the reason. Same gate as the owner review button.',
  { id: z.number().describe('Suggestion id from source_pending') },
  async ({ id }) => {
    let result = await evaluateAndEnact(db, id)
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    }
  },
)

  return server
}

if (process.env.MCP_TRANSPORT === 'http') {
  let token = process.env.MCP_TOKEN
  if (!token) {
    console.error('MCP_TRANSPORT=http requires MCP_TOKEN — refusing to start unauthenticated.')
    process.exit(1)
  }
  let expected = Buffer.from(`Bearer ${token}`)
  let port = Number(process.env.MCP_PORT ?? 44200)
  http
    .createServer(async (req, res) => {
      if (req.url !== '/mcp') {
        res.writeHead(404).end('not found')
        return
      }
      let presented = Buffer.from(req.headers.authorization ?? '')
      let ok = presented.length === expected.length && timingSafeEqual(presented, expected)
      if (!ok) {
        res.writeHead(401).end('unauthorized')
        return
      }
      let body: unknown
      try {
        body = req.method === 'GET' || req.method === 'DELETE' ? undefined : await readJson(req)
      } catch {
        res.writeHead(400).end('invalid json')
        return
      }
      let transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      try {
        await buildServer().connect(transport)
        await transport.handleRequest(req, res, body)
      } catch {
        if (!res.headersSent) res.writeHead(500).end('mcp error')
      } finally {
        await transport.close().catch(() => {})
      }
    })
    .listen(port, process.env.HOST || '127.0.0.1', () => console.log(`rssWiki MCP (streamable HTTP, stateless) on :${port}/mcp`))
} else {
  await buildServer().connect(new StdioServerTransport())
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c as Buffer))
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}
