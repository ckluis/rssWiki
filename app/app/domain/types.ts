// The contract between the rssWiki core and a domain.
//
// A domain is one folder under app/domains/ and has up to three entry files:
//   index.ts  config: names, feeds, vocabulary. Plain data, no imports from core.
//   data.ts   optional database hooks (extra tables, topic info, digest data).
//   web.tsx   optional pages and page sections.
// The core never imports a specific domain; it only reads these shapes.
import type { Database } from 'remix/data-table'
import type { Router } from 'remix/router'
import type { Handle, RemixNode } from 'remix/ui'

/** Kind of a tag. 'topic' and 'other' belong to the core; domains add more. */
export type TagKind = string

/** A source the domain subscribes to. */
export interface Provider {
  slug: string
  name: string
  homepage: string
  feedUrl?: string
  mode: 'feeds' | 'site' | 'page'
  note?: string
}

export interface SiteCopy {
  /** Site name, shown in the header and page titles. */
  title: string
  tagline: string
  description: string
  /** Description used in the home page's structured data. */
  seoDescription: string
  hero: { line1: string; line2: string; body: string }
  topicsDescription: string
  /** Second half of the 404 sentence: "<what> — <notFoundHint> Try searching…" */
  notFoundHint: string
  digest: { title: string; homeTitle: string; label: (week: string) => string; intro: string; description: string }
  /** Extra header links, shown between Topics and Week. */
  nav: Array<{ href: string; label: string }>
  /** Home page list of the most active member tags. Omit to hide the section. */
  members?: { title: string; sub: string; href: string; link: string }
}

export interface Vocabulary {
  /** Bump when the rules change, so rederive-entities.ts reprocesses articles. */
  version: number
  /** Known entities: pattern, canonical label, kind. Longest pattern wins. */
  gazetteer: Array<[RegExp, string, TagKind]>
  /** Explicit hierarchy: label → parents. */
  parents: Record<string, string[]>
  /** Labels that own things (companies, labs, teams). See providerFor(). */
  owners: string[]
  /** Families that carry versions: "<family> 5.1". */
  versionedFamilies: string[]
  /** Kind given to a version and its family when articles are re-derived. */
  familyKind: TagKind
  /** Lowercase alias → canonical label. */
  aliases: Record<string, string>
  /** Labels kept only with headline or repeated evidence: full pattern, bare pattern, label. */
  substance: Array<[RegExp, RegExp, string]>
  /** Named variants tagged alongside their family. */
  variants: Array<[RegExp, string]>
  variantKind: TagKind
  /** Variant label → short form that counts as a follow-on mention. */
  bareForms: Record<string, RegExp>
  /** Topic rules: pattern, topic label, relevance. */
  topicRules: Array<[RegExp, string, number]>
  /** Topic used when no rule fires, by source slug. */
  sourceTopics: Record<string, { label: string; relevance: number }>
  /** Topic used when nothing else fires. Empty: the article gets none. */
  defaultTopic: string
  /** Publisher names trimmed from page titles ("Post | Publisher"). Regex source. */
  titleSuffixes: string[]
}

export interface Kinds {
  /** Order of the groups on the topics index. */
  order: TagKind[]
  /** Kinds listed first, newest first, as the members of a topic. */
  members: TagKind[]
  /** Singular noun for a member, used in "Coverage by <noun>". */
  memberNoun: string
  /** Kinds whose pages describe an owner of members. */
  owners: TagKind[]
  ownerRosterTitle: string
  /** Opening of the automatic definition, by kind. */
  describe: Record<TagKind, (label: string, articles: string) => string>
  /** Verb in the topic brief, by kind. Defaults to "covers". */
  verbs: Record<TagKind, string>
}

export interface Domain {
  id: string
  site: SiteCopy
  feeds: Provider[]
  socialFeeds: Provider[]
  vocabulary: Vocabulary
  kinds: Kinds
}

export interface TagRow {
  id: number
  pref_label: string
  kind: string
}

export interface TopicContext {
  tag: TagRow
  allTags: TagRow[]
  narrowerLabels: string[]
  tagCounts: Map<number, number>
}

export interface DigestContext {
  start: number
  end: number
  weekIds: Set<string>
  articles: Array<{ id: string; source_id: number | null; headline: string; summary: string | null; published_at: number | null; fetched_at: number }>
  sourceNames: Map<number, string>
  tags: TagRow[]
  assignments: Array<{ article_id: string; tag_id: number }>
}

/** Short phrases about a week's extra data, for the places that list weeks. */
export interface DigestNotes {
  home: string[]
  index: string[]
  meta: string[]
}

export interface DomainData {
  /** Folder of extra migrations, relative to the app root. */
  migrations?: string
  /** Extra data for one topic page, passed to TopicPanel as `topic.domainInfo`. */
  topicInfo?(db: Database, context: TopicContext): Promise<unknown>
  /** Members for an owner page that has none in the hierarchy, best first. */
  fallbackRoster?(tag: TagRow): { ids: number[]; note: string } | null
  /** Extra fields merged into a week's stored digest. */
  digest?(db: Database, context: DigestContext): Promise<Record<string, unknown>>
  digestNotes?(digest: Record<string, unknown>): DigestNotes
}

type Section<P> = (handle: Handle<P>) => () => RemixNode

export interface DomainWeb {
  /** Adds the domain's own routes. */
  register?(router: Router<any>): void
  TopicPanel?: Section<{ topic: { label: string; domainInfo: unknown } }>
  /** Digest sections: before the claims, beside them, and after them. */
  DigestLead?: Section<{ digest: Record<string, unknown> }>
  DigestAside?: Section<{ digest: Record<string, unknown> }>
  DigestAfter?: Section<{ digest: Record<string, unknown> }>
}
