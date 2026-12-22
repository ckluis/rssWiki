// Pure bookmark-export parsing: Netscape bookmark HTML and generic
// bookmark JSON. No fetch, no DB — testable in isolation. Called by
// app/scripts/ingest-bookmarks.ts, which imports through ingestPage.

export interface BookmarkItem {
  url: string
  title?: string
  addedAt?: number
}

function cleanUrl(raw: string): string | null {
  let u = raw.trim()
  if (!/^https?:\/\//i.test(u)) return null
  return u.split('#')[0]
}

function toMs(n: unknown): number | undefined {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return undefined
  // Seconds (10 digits) vs milliseconds (13 digits).
  return n < 1e12 ? Math.round(n * 1000) : Math.round(n)
}

// Netscape bookmark format (Chrome/Firefox/Safari export, and most
// X/Twitter bookmark-export tools offer it):
//   <DT><A HREF="https://…" ADD_DATE="1757280000">Title</A>
export function parseBookmarkHtml(html: string): BookmarkItem[] {
  let out: BookmarkItem[] = []
  for (let m of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    let url = cleanUrl(m[1])
    if (!url) continue
    let attrs = m[0].slice(0, m[0].indexOf('>'))
    let epoch = Number(attrs.match(/\badd_date="(\d+)"/i)?.[1])
    let title = m[2].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || undefined
    out.push({ url, title, addedAt: toMs(epoch) })
  }
  return out
}

// Generic bookmark JSON: an array (or {bookmarks:[…]} wrapper) of objects
// with a URL field (url|href|link|expanded_url), an optional title field
// (title|name|text|full_text), and an optional timestamp field
// (addedAt|added_at|createdAt|created_at|timestamp, seconds or ms).
// This covers X bookmark-export JSON from common exporter tools, which all
// reduce to {url, title?, timestamp?} objects under various key names.
export function parseBookmarkJson(text: string): BookmarkItem[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  let arr: unknown = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as Record<string, unknown>).bookmarks)
      ? (parsed as Record<string, unknown>).bookmarks
      : null
  if (!Array.isArray(arr)) return []
  let out: BookmarkItem[] = []
  for (let entry of arr) {
    if (typeof entry !== 'object' || entry === null) continue
    let e = entry as Record<string, unknown>
    let raw =
      typeof e.url === 'string' ? e.url
      : typeof e.href === 'string' ? e.href
      : typeof e.link === 'string' ? e.link
      : typeof e.expanded_url === 'string' ? e.expanded_url
      : null
    let url = raw ? cleanUrl(raw) : null
    if (!url) continue
    let title =
      typeof e.title === 'string' ? e.title.trim() || undefined
      : typeof e.name === 'string' ? e.name.trim() || undefined
      : typeof e.text === 'string' ? e.text.trim().slice(0, 200) || undefined
      : typeof e.full_text === 'string' ? e.full_text.trim().slice(0, 200) || undefined
      : undefined
    let addedAt = toMs(e.addedAt ?? e.added_at ?? e.createdAt ?? e.created_at ?? e.timestamp)
    out.push({ url, title, addedAt })
  }
  return out
}
