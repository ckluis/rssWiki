import { authConfigured } from './owner.ts'

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

/**
 * Address the web server listens on. Without an owner token every visitor is
 * the owner, so any address other than this computer requires one.
 */
export function bindHost(host = process.env.HOST || '127.0.0.1'): string {
  if (!LOOPBACK.has(host) && !authConfigured()) {
    throw new Error(`HOST=${host} is reachable by others, so RSSWIKI_OWNER_TOKEN must be set.`)
  }
  return host
}
