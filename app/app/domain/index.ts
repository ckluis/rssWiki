// Active domain config. Set RSSWIKI_DOMAIN to pick a folder in app/domains/.
import { domainId } from './active.ts'
import type { Domain } from './types.ts'

export const domain: Domain = ((await import(`../domains/${domainId}/index.ts`)) as { domain: Domain }).domain
