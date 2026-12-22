import type { Database } from 'remix/data-table'
import { createContextKey, type Middleware } from 'remix/router'

import { db, ready } from '../data/db.ts'

export const databaseContext = createContextKey<Database>()

export function loadDatabase(): Middleware {
  return async (context, next) => {
    await ready()
    context.set(databaseContext, db)
    return next()
  }
}

export function requireDatabase(context: {
  get(key: typeof databaseContext): Database | undefined
}): Database {
  let db = context.get(databaseContext)
  if (!db) throw new Error('database missing from request context')
  return db
}
