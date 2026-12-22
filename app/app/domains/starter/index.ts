// The smallest useful domain. Copy this folder to start your own wiki:
// cp -r app/domains/starter app/domains/mine && RSSWIKI_DOMAIN=mine npm run dev
import type { Domain } from '../../domain/types.ts'

export const domain: Domain = {
  id: 'starter',
  site: {
    title: 'rssWiki',
    tagline: 'the personal knowledge compiler',
    description: 'A personal wiki of claims, topics, and relations, compiled from the feeds you follow.',
    seoDescription: 'An RSS-fed personal wiki: claims and topics compiled from primary sources.',
    hero: {
      line1: 'Your feeds go in.',
      line2: 'A wiki comes out.',
      body: 'rssWiki reads the sources you follow, extracts claims and entities, and grows a personal ontology that you explore like a wiki and query like an API.',
    },
    topicsDescription: 'The personal ontology: every concept with article coverage, ranked.',
    notFoundHint: 'the wiki may cover it under another name.',
    digest: {
      title: 'This Week',
      homeTitle: 'This week',
      label: (week) => week,
      intro: 'Every week, frozen: top claims, most cited stories, and themes you write. Drafts are review copies; only published weeks are permanent.',
      description: 'Every week: top claims, most cited stories, and themes, frozen as a permanent digest.',
    },
    nav: [],
  },
  // Feeds polled every hour. You can also add sources in the app.
  // { slug: 'example', name: 'Example Blog', homepage: 'https://example.com', feedUrl: 'https://example.com/feed.xml', mode: 'feeds' }
  feeds: [],
  socialFeeds: [],
  vocabulary: {
    version: 1,
    // Names to recognize, e.g. [/\bCRISPR\b/, 'CRISPR', 'technique']. Names that
    // recur in an article are picked up without being listed here.
    gazetteer: [],
    parents: {},
    owners: [],
    versionedFamilies: [],
    familyKind: 'topic',
    aliases: {},
    substance: [],
    variants: [],
    variantKind: 'topic',
    bareForms: {},
    topicRules: [
      [/research|paper|arxiv|study/i, 'research', 0.7],
      [/policy|regulat|legislat/i, 'policy', 0.65],
      [/funding|raised|valuation|billion|startup/i, 'business', 0.6],
      [/introducing|announc|launch|release/i, 'announcements', 0.6],
    ],
    sourceTopics: {},
    defaultTopic: '',
    titleSuffixes: [],
  },
  kinds: {
    order: ['topic', 'person', 'org', 'product', 'other'],
    members: [],
    memberNoun: 'member',
    owners: ['org'],
    ownerRosterTitle: 'Key efforts',
    describe: {},
    verbs: {},
  },
}
