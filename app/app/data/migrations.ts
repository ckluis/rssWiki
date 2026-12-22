import { loadMigrations } from 'remix/data-table/migrations/node'

import { domainData } from '../domain/data.ts'

/** Core migrations plus the active domain's, in id order. */
export async function allMigrations() {
  let core = await loadMigrations('./db/migrations')
  let extra = domainData.migrations ? await loadMigrations(domainData.migrations) : []
  return [...core, ...extra].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
