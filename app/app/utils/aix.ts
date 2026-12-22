// Pure OKF v0.2 / AIX v0.2 frontmatter serializer.
// Store once as AIX L2 — every file remains a valid OKF bundle file.

export interface BundleArticle {
  id: string
  headline: string
  urlCanonical: string
  summary?: string | null
  body?: string | null
  tags: Array<{ prefLabel: string; relevance: number }>
  links?: Array<{ rel: string; to: string; note?: string }>
  sourceUrl: string
  generatedAt: string
  staleAfter?: string
  confidence?: 'high' | 'medium' | 'low'
  sourceClass?: 'primary' | 'secondary' | 'synthesis' | 'external'
}

export function slugToFilename(id: string, publishedAt?: string): string {
  let date = publishedAt ?? 'undated'
  return `${date}-${id}.md`
}

function yamlString(value: string): string {
  if (/[:#\[\]{},&*!|>'"%@`\n]/.test(value) || value !== value.trim() || value === '') {
    return JSON.stringify(value)
  }
  return value
}

export function toAixMarkdown(article: BundleArticle): string {
  let tagList = article.tags
    .slice()
    .sort((a, b) => b.relevance - a.relevance)
    .map((t) => t.prefLabel)
  let lines: string[] = ['---', 'type: Article', `id: ${yamlString(article.id)}`]
  lines.push(`title: ${yamlString(article.headline)}`)
  lines.push(`resource: ${yamlString(article.urlCanonical)}`)
  if (tagList.length > 0) lines.push(`tags: [${tagList.map((t) => yamlString(t)).join(', ')}]`)
  lines.push(`generated: {by: ${yamlString('pipeline:rss-ingest/0.1')}, at: ${yamlString(article.generatedAt)}}`)
  if (article.staleAfter) lines.push(`stale_after: ${yamlString(article.staleAfter)}`)
  lines.push('status: stable')
  lines.push('sources:')
  lines.push(`  - id: ${yamlString('origin')}`)
  lines.push(`    resource: ${yamlString(article.sourceUrl)}`)
  lines.push(
    `provenance: {confidence: ${article.confidence ?? 'low'}, source: ${article.sourceClass ?? 'external'}}`,
  )
  if (article.links && article.links.length > 0) {
    lines.push('links:')
    for (let l of article.links) {
      let note = l.note ? `, note: ${yamlString(l.note)}` : ''
      lines.push(`  - {rel: ${yamlString(l.rel)}, to: ${yamlString(l.to)}${note}}`)
    }
  }
  // topical relevance is queryable in sqlite; mirrored here so the
  // file stays self-describing for OKF-only readers.
  if (article.tags.length > 0) {
    lines.push('topical_relevance:')
    for (let t of article.tags.slice().sort((a, b) => b.relevance - a.relevance)) {
      lines.push(`  ${yamlString(t.prefLabel)}: ${t.relevance.toFixed(2)}`)
    }
  }
  lines.push('---')
  lines.push(`# ${article.headline}`)
  lines.push('')
  if (article.summary) lines.push(article.summary, '')
  if (article.body) lines.push(article.body, '')
  if (article.links && article.links.length > 0) {
    for (let l of article.links) {
      lines.push(`See [${l.to}](./${l.to}.md).`)
    }
  }
  return lines.join('\n')
}
