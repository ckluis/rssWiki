// Name of the active domain: a folder under app/domains/.
export const domainId = process.env.RSSWIKI_DOMAIN || 'starter'

if (!/^[a-z0-9-]+$/.test(domainId)) throw new Error(`bad RSSWIKI_DOMAIN: ${domainId}`)
