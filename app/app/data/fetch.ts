// Every outbound request goes through here. Feeds and pages name their own
// links, so a hostile feed could otherwise point a hosted wiki at its private
// network: each redirect hop must resolve to a public address, and size, time
// and redirects are capped.
import { lookup } from 'node:dns/promises'

const FETCH_TIMEOUT_MS = 15000
const MAX_BYTES = 5_000_000
const MAX_REDIRECTS = 5
const UA = 'rssWiki/1.0 (+https://github.com/ckluis/rssWiki)'

export function validateUrl(raw: string): { url: string } | { error: string } {
  let s = raw.trim().slice(0, 500)
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return { error: 'not a URL' }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'only http(s) URLs' }
  if (u.username || u.password) return { error: 'credentials in URL are not allowed' }
  if (!u.hostname || u.hostname.length > 253) return { error: 'bad hostname' }
  return { url: u.toString() }
}

function ipv4Parts(ip: string): number[] | null {
  let m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
}

// True only for globally routable targets. Everything else (loopback,
// RFC1918, link-local, cloud metadata, multicast, reserved) is refused.
export function isPublicIp(ip: string): boolean {
  let low = ip.toLowerCase()
  // IPv4-mapped IPv6 embeds the real target.
  let mapped = low.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return isPublicIp(mapped[1])
  if (low === '::1' || low === '::' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd')) return false
  if (low.includes(':')) {
    // Other IPv6: allow only global unicast (2000::/3), minus documentation.
    if (low.startsWith('2001:db8:')) return false
    return low.startsWith('2') || low.startsWith('3')
  }
  let p = ipv4Parts(low)
  if (!p || p.some((n) => n > 255)) return false
  if (p[0] === 10) return false
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false
  if (p[0] === 192 && p[1] === 168) return false
  if (p[0] === 127) return false
  if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return false
  if (p[0] === 169 && p[1] === 254) return false
  if (p[0] >= 224) return false
  if (p[0] === 0) return false
  return true
}

/** RSSWIKI_ALLOW_PRIVATE_HOSTS=1 lets it read feeds on your own network. */
export async function hostIsPublic(hostname: string, allowPrivate = process.env.RSSWIKI_ALLOW_PRIVATE_HOSTS === '1'): Promise<boolean> {
  if (allowPrivate) return true
  try {
    let addrs = await lookup(hostname.replace(/^\[|\]$/g, ''), { all: true })
    if (addrs.length === 0) return false
    return addrs.every((a) => isPublicIp(a.address))
  } catch {
    return false
  }
}

interface FetchResult {
  ok: boolean
  status: number
  url: string
  contentType: string
  text: string
}

// Redirects followed manually so every hop re-validates scheme + host.
export async function fetchValidated(startUrl: string, opts: { allowPrivate?: boolean; timeoutMs?: number } = {}): Promise<FetchResult> {
  let url = startUrl
  let status = 0
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let valid = validateUrl(url)
    if ('error' in valid) return { ok: false, status, url, contentType: '', text: '' }
    let host = new URL(valid.url).hostname
    if (!(await hostIsPublic(host, opts.allowPrivate))) return { ok: false, status, url, contentType: '', text: '' }
    let ctrl = new AbortController()
    let timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS)
    try {
      let res = await fetch(valid.url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/rss+xml,application/atom+xml,application/xml,text/xml' }, redirect: 'manual', signal: ctrl.signal })
      status = res.status
      if (res.status >= 300 && res.status < 400) {
        let loc = res.headers.get('location')
        await res.body?.cancel().catch(() => {})
        if (!loc || hop === MAX_REDIRECTS) return { ok: false, status, url: valid.url, contentType: '', text: '' }
        url = new URL(loc, valid.url).toString()
        continue
      }
      if (!res.ok || !res.body) {
        await res.body?.cancel().catch(() => {})
        return { ok: false, status, url: valid.url, contentType: '', text: '' }
      }
      let contentType = res.headers.get('content-type') ?? ''
      let reader = res.body.getReader()
      let chunks: Uint8Array[] = []
      let bytes = 0
      for (;;) {
        let { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        bytes += value.byteLength
        if (bytes > MAX_BYTES) {
          await reader.cancel().catch(() => {})
          return { ok: false, status, url: valid.url, contentType, text: '' }
        }
        chunks.push(value)
      }
      let buf = Buffer.concat(chunks.map((c) => Buffer.from(c)))
      return { ok: true, status, url: valid.url, contentType, text: buf.toString('utf8') }
    } catch {
      return { ok: false, status, url, contentType: '', text: '' }
    } finally {
      clearTimeout(timer)
    }
  }
  return { ok: false, status, url, contentType: '', text: '' }
}

export async function fetchText(url: string, timeoutMs = 20000): Promise<{ ok: boolean; status: number; url: string; text: string }> {
  let { ok, status, url: finalUrl, text } = await fetchValidated(url, { timeoutMs })
  return { ok, status, url: finalUrl, text }
}

/**
 * Third-party reader for pages that refuse a direct fetch. Off unless
 * RSSWIKI_READER_FALLBACK=1, because it sends the page's address to r.jina.ai.
 */
export async function fetchViaReader(url: string): Promise<{ ok: boolean; text: string }> {
  if (process.env.RSSWIKI_READER_FALLBACK !== '1') return { ok: false, text: '' }
  let res = await fetchValidated(`https://r.jina.ai/${url}`, { timeoutMs: 30000 })
  return { ok: res.ok && res.text.length >= 200, text: res.text }
}
