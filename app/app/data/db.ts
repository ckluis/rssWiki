import { createSqliteDatabase } from 'remix/data-table/sqlite'

import { domainId } from '../domain/active.ts'
import { allMigrations } from './migrations.ts'

let filename = process.env.RSSWIKI_DB ?? './db/rsswiki.db'

export let db = createSqliteDatabase({ filename, foreignKeys: true })

let migrated: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  if (!migrated) {
    migrated = (async () => {
      try {
        await db.migrate(await allMigrations())
      } catch (error) {
        if (error instanceof Error && /missing from current migrations/.test(error.message)) {
          throw new Error(`${filename} was created by another domain; RSSWIKI_DOMAIN is "${domainId}". ${error.message}`, { cause: error })
        }
        throw error
      }
    })()
  }
  return migrated
}
