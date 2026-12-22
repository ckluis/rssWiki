// Compute the weekly digest, freeze it as a draft, publish
// on explicit approval. Drafts are viewable (noindex) for review; only
// published weeks appear in the archive and sitemaps.
//
// Run:
//   node --import remix/node-tsx app/scripts/generate-week.ts [--week 2026-W38] [--dry-run]
//   node --import remix/node-tsx app/scripts/generate-week.ts --week 2026-W38 --themes themes.json [--publish] [--force]
//
// themes.json: [{ "title": "...", "body": "...", "articleIds": ["..."] }]
// Article ids are validated against the week's articles (warnings only).
// Published weeks are never overwritten without --force.
import { readFileSync } from 'node:fs'

import { db, ready } from '../data/db.ts'
import { currentWeekId, digestForWeek, type WeekTheme } from '../data/digest.ts'
import { domainData } from '../domain/data.ts'
import { weekDigests } from '../data/schema.ts'

function argVal(name: string): string | null {
  let i = process.argv.indexOf(name)
  return i >= 0 ? (process.argv[i + 1] ?? null) : null
}

async function main() {
  let week = argVal('--week') ?? currentWeekId()
  let dryRun = process.argv.includes('--dry-run')
  let publish = process.argv.includes('--publish')
  let force = process.argv.includes('--force')
  let themesPath = argVal('--themes')
  await ready()
  let digest = await digestForWeek(db, week)
  console.log(`${week} (${digest.startDay} → ${digest.endDay}): ${digest.articleCount} articles from ${digest.sourceCount} sources`)
  let notes = domainData.digestNotes?.(digest).meta ?? []
  console.log([`${digest.topClaims.length} claims`, `${digest.cited.length} cited`, ...notes].join(', '))

  let themes: WeekTheme[] = []
  if (themesPath) {
    let raw = JSON.parse(readFileSync(themesPath, 'utf8')) as unknown
    if (!Array.isArray(raw)) throw new Error('themes file must be a JSON array')
    let weekIds = new Set(digest.articleIds)
    for (let t of raw as Array<{ title?: unknown; body?: unknown; articleIds?: unknown }>) {
      if (typeof t.title !== 'string' || typeof t.body !== 'string') throw new Error('each theme needs string title + body')
      let ids = Array.isArray(t.articleIds) ? t.articleIds.filter((id): id is string => typeof id === 'string') : []
      for (let id of ids) {
        if (!weekIds.has(id)) {
          // Themes may reference any story, but flag off-week links.
          console.log(`  warning: theme "${t.title}" links ${id}, outside this week`)
        }
      }
      themes.push({ title: t.title, body: t.body, articleIds: ids })
    }
    console.log(`themes: ${themes.length} from ${themesPath}`)
  }
  if (dryRun) {
    console.log('DRY RUN — nothing written')
    return
  }

  let now = Date.now()
  let existing = (await db.findOne(weekDigests, { where: { week } })) as { status: string } | null
  if (existing?.status === 'published' && !force) {
    console.log(`${week} is already published — pass --force to regenerate (payload will be replaced)`)
    return
  }
  let keepThemes: WeekTheme[] = []
  if (existing) {
    try {
      let parsed = JSON.parse(((existing as unknown as { themes_json?: string }).themes_json ?? '[]')) as unknown
      if (Array.isArray(parsed)) keepThemes = parsed as WeekTheme[]
    } catch {
      keepThemes = []
    }
  }
  let record = {
    week,
    status: publish ? 'published' : (existing?.status ?? 'draft'),
    payload_json: JSON.stringify(digest),
    themes_json: JSON.stringify(themesPath ? themes : keepThemes),
    updated_at: now,
  }
  if (existing) {
    await db.query(weekDigests).where({ week }).update(record)
  } else {
    await db.create(weekDigests, { ...record, created_at: now })
  }
  console.log(`${publish ? 'PUBLISHED' : 'draft saved'} ${week}${publish ? '' : ' — review at /week/' + week + ', publish with --publish'}`)
}

if ((process.argv[1] ?? '').replace(/\\/g, '/').endsWith('scripts/generate-week.ts')) {
  await main()
}
