// Active domain's pages and page sections.
import { domainId } from './active.ts'
import type { DomainWeb } from './types.ts'

export const domainWeb: DomainWeb = ((await import(`../domains/${domainId}/web.tsx`)) as { web: DomainWeb }).web
