// Owner gate: every state-changing HTTP route requires proof of ownership,
// everything read-only stays public. Local MCP (stdio) is the owner by
// construction and bypasses this entirely.
//
// Token: RSSWIKI_OWNER_TOKEN. Presented as the rsswiki_owner cookie (set by
// POST /owner/unlock), an Authorization: Bearer header, or x-owner-token.
// Compared timing-safe. When the env var is UNSET the gate stands open —
// so bind.ts refuses to listen beyond this computer until it is set.
import { timingSafeEqual } from 'node:crypto'

export const OWNER_COOKIE = 'rsswiki_owner'

export function ownerToken(): string {
  return process.env.RSSWIKI_OWNER_TOKEN ?? ''
}

export function authConfigured(): boolean {
  return ownerToken().length > 0
}

export function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false
  let ab = Buffer.from(a)
  let bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}

function bearer(header: string | null): string {
  if (!header) return ''
  let m = header.match(/^Bearer\s+(.+)$/i)
  return (m?.[1] ?? '').trim()
}

function cookieValue(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return ''
  for (let part of cookieHeader.split(';')) {
    let idx = part.indexOf('=')
    if (idx < 0) continue
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return ''
}

export function isOwnerRequest(req: Request): boolean {
  let token = ownerToken()
  if (!token) return true
  return (
    safeEqual(cookieValue(req.headers.get('cookie'), OWNER_COOKIE), token) ||
    safeEqual(bearer(req.headers.get('authorization')), token) ||
    safeEqual((req.headers.get('x-owner-token') ?? '').trim(), token)
  )
}

// Null when allowed; a 403 Response when denied. Call at the top of every
// mutating action: `let denied = denyUnlessOwner(context.request); if (denied) return denied`.
export function denyUnlessOwner(req: Request): Response | null {
  if (isOwnerRequest(req)) return null
  return new Response('Forbidden — owner access required.', { status: 403 })
}

export function ownerCookieHeader(token: string, clear = false, secure = false): string {
  let parts = [`${OWNER_COOKIE}=${clear ? '' : encodeURIComponent(token)}`, 'Path=/', 'SameSite=Lax', 'HttpOnly']
  parts.push(clear ? 'Max-Age=0' : 'Max-Age=31536000')
  if (secure) parts.push('Secure')
  return parts.join('; ')
}
