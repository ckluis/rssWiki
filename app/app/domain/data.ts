// Active domain's database hooks. Separate from index.ts because these
// modules import core code that itself reads the domain config.
import { domainId } from './active.ts'
import type { DomainData } from './types.ts'

export const domainData: DomainData = ((await import(`../domains/${domainId}/data.ts`)) as { data: DomainData }).data
