import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import { Shell, TagChip } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import { CommandPalette } from '../public/command-palette.tsx'
import type { TopicPage } from '../../data/queries.ts'
import { buildTopicUrl, removeWith, toggleWith } from './filters.ts'
import { stanceLabel } from '../wiki/page.tsx'
import { domain } from '../../domain/index.ts'
import { domainWeb } from '../../domain/web.ts'

const { TopicPanel } = domainWeb

const KIND_ORDER = domain.kinds.order
const kindName = (kind: string) => (kind === 'other' ? 'name' : kind)
const kindTitle = (kind: string) => `${kindName(kind)}s`
const FOLD_AFTER = 8

export function TopicsIndexPage(handle: Handle<{ tags: Array<{ label: string; count: number; kind: string }>; expanded: string; head: HeadMeta; cards: Array<{ label: string; kind: string; count: number; definition: string; latestHeadline: string | null; latestAt: number | null }> }>) {
  return () => {
    let expanded = handle.props.expanded
    let groups = KIND_ORDER.map((kind) => ({
      kind,
      items: handle.props.tags.filter((t) => (t.kind || 'topic') === kind),
    })).filter((g) => g.items.length > 0)
    return (
      <Shell title={`Topics — ${domain.site.title}`} head={handle.props.head}>
        <h1 mix={css({ fontSize: '26px', margin: '4px 0 4px' })}>Topics</h1>
        <p mix={css({ color: 'var(--muted)', marginTop: 0 })}>
          The personal ontology — {handle.props.tags.length} concepts grouped by kind. Every tag in
          the wiki lives here with its definition, hierarchy, and coverage.
        </p>
        {handle.props.cards.length > 0 ? (
          <section aria-label="Featured topics">
            <h2 mix={css({ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--muted)', margin: '20px 0 8px' })}>
              Featured · most covered
            </h2>
            <div mix={css({ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' })}>
              {handle.props.cards.map((c) => (
                <article
                  key={c.label}
                  mix={css({ border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '14px', padding: '14px 16px' })}
                >
                  <div mix={css({ display: 'flex', gap: '8px', alignItems: 'baseline', justifyContent: 'space-between' })}>
                    <a
                      href={routes.topics.show.href({ tag: c.label })}
                      mix={css({ fontWeight: 800, fontSize: '17px', color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}
                    >
                      {c.label}
                    </a>
                    <span mix={css({ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' })}>
                      {c.count.toLocaleString()}
                    </span>
                  </div>
                  <div mix={css({ color: 'var(--muted)', fontSize: '12px', marginTop: '2px' })}>
                    {kindName(c.kind)} · {c.count.toLocaleString()} articles
                  </div>
                  <p mix={css({ fontSize: '13.5px', color: 'var(--muted)', margin: '8px 0 0', display: '-webkit-box', overflow: 'hidden' })} style={{ WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                    {c.definition}
                  </p>
                  {c.latestHeadline ? (
                    <div mix={css({ fontSize: '12.5px', marginTop: '8px', color: 'var(--muted)' })}>
                      Latest{c.latestAt ? ` · ${new Date(c.latestAt).toISOString().slice(0, 10)}` : ''}:{' '}
                      <span mix={css({ color: 'var(--ink)' })}>
                        {c.latestHeadline.length > 80 ? `${c.latestHeadline.slice(0, 80)}…` : c.latestHeadline}
                      </span>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {groups.map((g) => {
          let open = expanded === g.kind
          let visible = open ? g.items : g.items.slice(0, FOLD_AFTER)
          let hidden = g.items.length - visible.length
          return (
            <section key={g.kind}>
              <h2 mix={css({ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--muted)', margin: '20px 0 8px' })}>
                {kindTitle(g.kind)} · {g.items.length}
              </h2>
              <div mix={css({ display: 'flex', gap: '8px', flexWrap: 'wrap' })}>
                {visible.map((t) => (
                  <a
                    key={t.label}
                    href={routes.topics.show.href({ tag: t.label })}
                    mix={css({
                      border: '1px solid var(--line)',
                      background: 'var(--panel)',
                      borderRadius: '999px',
                      padding: '6px 14px',
                      color: 'var(--ink)',
                      textDecoration: 'none',
                      fontSize: '14px',
                      '&:hover': { borderColor: 'var(--accent)' },
                    })}
                  >
                    {t.label} <span mix={css({ color: 'var(--muted)' })}>×{t.count}</span>
                  </a>
                ))}
                {hidden > 0 ? (
                  <a
                    href={`${routes.topics.index.href()}?show=${g.kind}`}
                    mix={css({
                      border: '1px dashed var(--line)',
                      borderRadius: '999px',
                      padding: '6px 14px',
                      color: 'var(--muted)',
                      textDecoration: 'none',
                      fontSize: '14px',
                      '&:hover': { borderColor: 'var(--accent)', color: 'var(--ink)' },
                    })}
                  >
                    see {hidden} more →
                  </a>
                ) : null}
                {open && g.items.length > FOLD_AFTER ? (
                  <a
                    href={routes.topics.index.href()}
                    mix={css({ borderRadius: '999px', padding: '6px 14px', color: 'var(--muted)', fontSize: '14px' })}
                  >
                    show less ✕
                  </a>
                ) : null}
              </div>
            </section>
          )
        })}
        <CommandPalette />
      </Shell>
    )
  }
}

function HierarchyRow(handle: Handle<{ label: string; items: string[] }>) {
  return () => {
    if (handle.props.items.length === 0) return null
    return (
      <div mix={css({ fontSize: '13.5px', margin: '4px 0' })}>
        <span mix={css({ color: 'var(--muted)' })}>{handle.props.label}: </span>
        {handle.props.items.map((l, i) => (
          <span key={l}>
            {i > 0 ? ' · ' : ''}
            <a href={routes.topics.show.href({ tag: l })} mix={css({ color: 'var(--ink)' })}>
              {l}
            </a>
          </span>
        ))}
      </div>
    )
  }
}

export function TopicShowPage(handle: Handle<{ topic: TopicPage; title: string; fq: string; fwith: string[]; fsort: string; frange: number; head: HeadMeta }>) {
  return () => {
    let t = handle.props.topic
    let fq = handle.props.fq
    let fwith = handle.props.fwith
    let fsort = handle.props.fsort
    let frange = handle.props.frange === 3 || handle.props.frange === 6 ? handle.props.frange : 12
    let filtered = fq || fwith.length > 0
    let self = routes.topics.show.href({ tag: t.label })
    let linkFor = (patch: { q?: string; with?: string[]; sort?: string; range?: number }) => {
      return buildTopicUrl(self, {
        q: patch.q !== undefined ? patch.q : fq,
        withFilters: patch.with !== undefined ? patch.with : fwith,
        sort: patch.sort !== undefined ? patch.sort : fsort,
        range: patch.range !== undefined ? patch.range : frange,
      })
    }
    return (
      <Shell title={handle.props.title} head={handle.props.head}>
        <nav aria-label="Breadcrumb" mix={css({ margin: 0, fontSize: '13.5px', color: 'var(--muted)' })}>
          <a href={routes.topics.index.href()} mix={css({ color: 'var(--muted)' })}>
            Topics
          </a>{' '}
          / <span aria-current="page">{t.label}</span>
        </nav>
        <p mix={css({ margin: '8px 0 0', display: 'flex', gap: '8px' })}>
          <span
            mix={css({
              fontSize: '11.5px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--accent)',
              border: '1px solid var(--line)',
              borderRadius: '6px',
              padding: '1px 7px',
            })}
          >
            {kindName(t.kind)}
          </span>
          <span
            title={
              t.definitionSource === 'curated'
                ? 'Human-written definition'
                : t.definitionSource === 'llm'
                  ? 'LLM-written definition, review pending'
                  : 'Computed from wiki coverage — no curated definition yet'
            }
            mix={css({
              fontSize: '11.5px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--muted)',
              border: '1px solid var(--line)',
              borderRadius: '6px',
              padding: '1px 7px',
            })}
          >
            {t.definitionSource === 'curated' ? '✒ curated' : t.definitionSource === 'llm' ? '✦ llm draft' : '◌ auto'}
          </span>
        </p>
        <h1 mix={css({ fontSize: '28px', margin: '6px 0' })}>{t.label}</h1>
        {t.definition ? (
          <p mix={css({ fontSize: '15.5px', maxWidth: '62ch' })}>{t.definition}</p>
        ) : (
          <p mix={css({ color: 'var(--muted)', fontSize: '13.5px' })}>
            No curated definition yet — coverage below defines it implicitly.
          </p>
        )}
        <p data-depth="brief" mix={css({ fontSize: '14px', maxWidth: '68ch', borderLeft: '3px solid var(--accent)', paddingLeft: '12px', color: 'var(--ink)' })}>
          {t.brief}
        </p>
        {TopicPanel && t.domainInfo ? <TopicPanel topic={t} /> : null}
        <HierarchyRow label="Broader" items={t.broader} />
        <div mix={css({ fontSize: '13.5px', margin: '4px 0' })}>
          <span mix={css({ color: 'var(--muted)' })}>Narrower: </span>
          {t.narrower.length === 0 ? <span mix={css({ color: 'var(--muted)' })}>—</span> : null}
          {t.narrower.map((n, i) => (
            <span key={n.label}>
              {i > 0 ? ' · ' : ''}
              <a href={routes.topics.show.href({ tag: n.label })} mix={css({ color: 'var(--ink)' })}>
                {n.label}
              </a>{' '}
              <span mix={css({ color: 'var(--accent)', fontSize: '12.5px' })}>×{n.count}</span>
            </span>
          ))}
        </div>
        {t.similar.length > 0 ? (
          <div mix={css({ fontSize: '13.5px', margin: '4px 0' })}>
            <span mix={css({ color: 'var(--muted)' })}>Similar: </span>
            {t.similar.map((s, i) => (
              <span key={s.label}>
                {i > 0 ? ' · ' : ''}
                <a href={routes.topics.show.href({ tag: s.label })} mix={css({ color: 'var(--ink)' })}>
                  {s.label}
                </a>
              </span>
            ))}
          </div>
        ) : null}
        <p mix={css({ color: 'var(--muted)', marginTop: '8px' })}>
          {t.articleCount} article{t.articleCount === 1 ? '' : 's'}
          {filtered ? <span> · showing {t.filteredCount}</span> : null}
        </p>
        <form
          method="get"
          action={self}
          mix={css({ display: 'flex', gap: '8px', margin: '12px 0', flexWrap: 'wrap' })}
        >
          {fwith.map((w) => (
            <input key={w} type="hidden" name="with" value={w} />
          ))}
          {fsort !== 'relevance' ? <input type="hidden" name="sort" value={fsort} /> : null}
          {frange === 3 || frange === 6 ? <input type="hidden" name="range" value={String(frange)} /> : null}
          <input
            name="q"
            value={fq}
            placeholder={`Filter ${t.articleCount} ${t.label} articles…`}
            autocomplete="off"
            mix={css({
              font: 'inherit',
              flex: '1 1 220px',
              color: 'var(--ink)',
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: '10px',
              padding: '9px 12px',
            })}
          />
          <button
            type="submit"
            mix={css({
              background: 'var(--accent)',
              color: '#06281a',
              fontWeight: 700,
              border: 0,
              borderRadius: '10px',
              padding: '9px 16px',
              cursor: 'pointer',
            })}
          >
            Filter
          </button>
          {filtered ? (
            <a href={self} mix={css({ alignSelf: 'center', color: 'var(--muted)', fontSize: '13px' })}>
              clear ✕
            </a>
          ) : null}
        </form>
        <div
          role="group"
          aria-label="Active filters and sort"
          mix={css({ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '4px', fontSize: '13px', border: '1px solid var(--line)', borderRadius: '12px', padding: '8px 12px', background: filtered ? 'var(--panel)' : 'transparent' })}
        >
          <span mix={css({ color: 'var(--muted)', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' })}>
            {filtered ? 'Filters on' : 'Filters'}
          </span>
          <span mix={css({ display: 'inline-flex', border: '1px solid var(--line)', borderRadius: '999px', overflow: 'hidden' })}>
            <a
              href={linkFor({ sort: 'relevance' })}
              aria-pressed={fsort === 'relevance' ? 'true' : 'false'}
              title="Sort by topical relevance"
              mix={css({
                padding: '2px 12px',
                textDecoration: 'none',
                background: fsort === 'relevance' ? 'var(--chip)' : 'transparent',
                color: fsort === 'relevance' ? 'var(--ink)' : 'var(--muted)',
                fontWeight: fsort === 'relevance' ? 700 : 400,
              })}
            >
              relevance
            </a>
            <a
              href={linkFor({ sort: 'newest' })}
              aria-pressed={fsort === 'newest' ? 'true' : 'false'}
              title="Sort newest first"
              mix={css({
                padding: '2px 12px',
                textDecoration: 'none',
                background: fsort === 'newest' ? 'var(--chip)' : 'transparent',
                color: fsort === 'newest' ? 'var(--ink)' : 'var(--muted)',
                fontWeight: fsort === 'newest' ? 700 : 400,
              })}
            >
              newest
            </a>
          </span>
          {fq ? (
            <span mix={css({ display: 'inline-flex', gap: '6px', alignItems: 'center', border: '1px solid var(--accent)', borderRadius: '999px', padding: '2px 6px 2px 10px' })}>
              “{fq}”
              <a href={linkFor({ q: '' })} title="Remove text filter" aria-label={`Remove text filter ${fq}`} mix={css({ color: 'var(--accent)', textDecoration: 'none', fontWeight: 700 })}>
                ✕
              </a>
            </span>
          ) : null}
          {fwith.map((w) => (
            <span key={w} mix={css({ display: 'inline-flex', gap: '6px', alignItems: 'center', border: '1px solid var(--accent)', borderRadius: '999px', padding: '2px 6px 2px 10px' })}>
              +{w}
              <a href={linkFor({ with: removeWith(fwith, w) })} title={`Remove filter ${w}`} aria-label={`Remove filter ${w}`} mix={css({ color: 'var(--accent)', textDecoration: 'none', fontWeight: 700 })}>
                ✕
              </a>
            </span>
          ))}
          {filtered ? (
            <a href={self} mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
              Clear all
            </a>
          ) : (
            <span mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>showing all {t.filteredCount} articles</span>
          )}
        </div>
        {t.relatedTags.length > 0 ? (
          <div mix={css({ margin: '12px 0' })}>
            <div mix={css({ fontSize: '13px', color: 'var(--muted)', marginBottom: '6px' })}>Filter by co-topic — dashed chips add, filled chips remove</div>
            <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
              {t.relatedTags.map((r) => {
                let active = fwith.includes(r.label)
                return (
                  <a
                    key={r.label}
                    href={linkFor({ with: toggleWith(fwith, r.label) })}
                    title={
                      active
                        ? `Remove ${r.label} from the filter`
                        : `Show ${t.label} articles also about ${r.label}`
                    }
                    aria-pressed={active ? 'true' : 'false'}
                    mix={css({
                      fontSize: '12.5px',
                      border: active ? '1px solid var(--accent)' : '1px dashed var(--line)',
                      background: active ? 'var(--chip)' : 'transparent',
                      borderRadius: '999px',
                      padding: '2px 10px',
                      color: 'var(--ink)',
                      textDecoration: 'none',
                      fontWeight: active ? 700 : 400,
                      '&:hover': { borderColor: 'var(--accent)', borderStyle: 'solid' },
                    })}
                  >
                    {active ? `✓ ${r.label}` : `+ ${r.label}`}{' '}
                    <span mix={css({ color: 'var(--muted)', fontWeight: 400 })}>×{r.overlap}</span>
                  </a>
                )
              })}
            </div>
          </div>
        ) : null}
        {t.roster.length > 0 ? (
          <section data-depth="roster" mix={css({ margin: '16px 0' })}>
            <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>
              {domain.kinds.owners.includes(t.kind) ? domain.kinds.ownerRosterTitle : 'Key members'}
              <span mix={css({ color: 'var(--muted)', fontWeight: 400, fontSize: '13px' })}>{` · ${t.rosterNote}`}</span>
            </h2>
            <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
              {t.roster.map((r, i) => (
                <a
                  key={r.label}
                  href={routes.topics.show.href({ tag: r.label })}
                  title={`${r.count} articles${r.latestAt ? ` · latest ${new Date(r.latestAt).toISOString().slice(0, 10)}` : ''}`}
                  mix={css({
                    fontSize: '13px',
                    border: '1px solid var(--line)',
                    background: i === 0 ? 'var(--chip)' : 'transparent',
                    borderRadius: '999px',
                    padding: '3px 12px',
                    color: 'var(--ink)',
                    textDecoration: 'none',
                    '&:hover': { borderColor: 'var(--accent)' },
                  })}
                >
                  {r.label} <span mix={css({ color: 'var(--muted)' })}>×{r.count}</span>
                  {i === 0 && r.latestAt ? <span mix={css({ color: 'var(--accent)', fontSize: '11px' })}> ● latest</span> : null}
                </a>
              ))}
            </div>
          </section>
        ) : null}
        {t.groups.length > 0 ? (
          <section data-depth="groups" mix={css({ margin: '20px 0' })}>
            <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>Coverage by {t.roster.some((r) => domain.kinds.members.includes(r.kind)) ? domain.kinds.memberNoun : 'angle'}</h2>
            <div mix={css({ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' })}>
              {t.groups.map((g) => (
                <div key={g.label} mix={css({ border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '12px', padding: '10px 14px' })}>
                  <div mix={css({ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' })}>
                    <a
                      href={linkFor({ with: toggleWith(fwith, g.label) })}
                      title={fwith.includes(g.label) ? `Remove ${g.label} from the filter` : `Filter to ${t.label} articles also about ${g.label}`}
                      aria-pressed={fwith.includes(g.label) ? 'true' : 'false'}
                      mix={css({
                        fontWeight: 700,
                        color: 'var(--ink)',
                        textDecoration: 'none',
                        borderBottom: fwith.includes(g.label) ? '2px solid var(--accent)' : '2px dashed var(--line)',
                      })}
                    >
                      {fwith.includes(g.label) ? `✓ ${g.label}` : `+ ${g.label}`}
                    </a>
                    <span mix={css({ color: 'var(--muted)', fontSize: '12.5px', whiteSpace: 'nowrap' })}>×{g.count}</span>
                  </div>
                  <ul mix={css({ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: '6px', fontSize: '13px' })}>
                    {g.items.map((a) => (
                      <li key={a.id}>
                        <a href={routes.wiki.show.href({ id: a.id })} mix={css({ color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}>
                          {a.headline.length > 90 ? `${a.headline.slice(0, 90)}…` : a.headline}
                        </a>
                        {a.tags.length > 0 ? (
                          <div mix={css({ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' })}>
                            {a.tags.slice(0, 3).map((tg) => (
                              <TagChip key={tg.label} label={tg.label} relevance={tg.relevance} />
                            ))}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {t.latest.length > 0 ? (
          <section data-depth="latest" mix={css({ margin: '20px 0' })}>
            <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>Latest</h2>
            <ul mix={css({ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '6px', fontSize: '13.5px' })}>
              {t.latest.map((a) => (
                <li key={a.id} mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', flexWrap: 'wrap' })}>
                  {a.publishedAt ? (
                    <span mix={css({ color: 'var(--muted)', fontSize: '12px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })}>
                      {new Date(a.publishedAt).toISOString().slice(0, 10)}
                    </span>
                  ) : null}
                  <a href={routes.wiki.show.href({ id: a.id })} mix={css({ color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}>
                    {a.headline}
                  </a>
                  {a.tags.length > 0 ? (
                    <span mix={css({ display: 'inline-flex', gap: '4px', flexWrap: 'wrap' })}>
                      {a.tags.slice(0, 3).map((tg) => (
                        <TagChip key={tg.label} label={tg.label} relevance={tg.relevance} />
                      ))}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {t.topClaims.length > 0 ? (
          <section data-depth="claims" mix={css({ margin: '20px 0' })}>
            <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>Key claims</h2>
            <div mix={css({ display: 'grid', gap: '8px' })}>
              {t.topClaims.map((c, i) => (
                <div
                  key={`${c.articleId}-${i}`}
                  mix={css({ borderLeft: '3px solid var(--accent)', background: 'var(--panel)', borderRadius: '0 10px 10px 0', padding: '8px 12px' })}
                >
                  <div mix={css({ fontSize: '14px' })}>{c.text}</div>
                  <div mix={css({ fontSize: '12px', color: 'var(--muted)', marginTop: '4px', display: 'flex', gap: '8px', alignItems: 'center' })}>
                    <span
                      mix={css({
                        fontSize: '11px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        border: '1px solid var(--line)',
                        borderRadius: '6px',
                        padding: '0 6px',
                      })}
                    >
                      {stanceLabel(c.stance)}
                    </span>
                    <a href={routes.wiki.show.href({ id: c.articleId })} mix={css({ color: 'var(--muted)' })}>
                      {c.headline.length > 80 ? `${c.headline.slice(0, 80)}…` : c.headline}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {t.timeline.length > 0 ? (
          <section data-depth="timeline" mix={css({ margin: '20px 0' })}>
            <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>Version timeline</h2>
            <div mix={css({ display: 'flex', gap: '0', alignItems: 'stretch', flexWrap: 'wrap' })}>
              {t.timeline.map((v, i) => (
                <span key={v.label} mix={css({ display: 'flex', alignItems: 'center' })}>
                  {i > 0 ? <span mix={css({ color: 'var(--muted)', padding: '0 4px' })} aria-hidden="true">→</span> : null}
                  <a
                    href={routes.topics.show.href({ tag: v.label })}
                    title={`${v.count} articles`}
                    mix={css({
                      border: '1px solid var(--line)',
                      background: 'var(--panel)',
                      borderRadius: '8px',
                      padding: '4px 10px',
                      color: 'var(--ink)',
                      textDecoration: 'none',
                      fontSize: '13px',
                      whiteSpace: 'nowrap',
                      '&:hover': { borderColor: 'var(--accent)' },
                    })}
                  >
                    {v.label} <span mix={css({ color: 'var(--muted)' })}>×{v.count}</span>
                  </a>
                </span>
              ))}
            </div>
          </section>
        ) : null}
        <section data-depth="histogram" mix={css({ margin: '20px 0' })}>
          <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>Article volume · last {frange} months</h2>
          <div mix={css({ display: 'flex', gap: '8px', marginBottom: '8px' })} role="group" aria-label="Coverage time range">
            {[3, 6, 12].map((n) => (
              <a
                key={n}
                href={linkFor({ range: n })}
                aria-pressed={frange === n ? 'true' : 'false'}
                mix={css({
                  fontSize: '12.5px',
                  border: frange === n ? '1px solid var(--accent)' : '1px solid var(--line)',
                  background: frange === n ? 'var(--chip)' : 'transparent',
                  borderRadius: '999px',
                  padding: '2px 12px',
                  color: frange === n ? 'var(--ink)' : 'var(--muted)',
                  textDecoration: 'none',
                  fontWeight: frange === n ? 700 : 400,
                })}
              >
                {n}M
              </a>
            ))}
          </div>
          <div mix={css({ display: 'flex', gap: '4px', alignItems: 'flex-end', height: '88px' })} role="img" aria-label={`Monthly article volume for ${t.label}`}>
            {t.histogram.map((b) => {
              let max = Math.max(1, ...t.histogram.map((x) => x.count))
              return (
                <div key={b.key} title={`${b.key}: ${b.count}`} mix={css({ flex: '1 1 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', minWidth: 0 })}>
                  <span mix={css({ fontSize: '10px', color: 'var(--muted)' })}>{b.count > 0 ? b.count : ''}</span>
                  <div
                    mix={css({
                      width: '100%',
                      minHeight: b.count > 0 ? '3px' : '1px',
                      height: `${Math.round((b.count / max) * 56)}px`,
                      background: b.count > 0 ? 'var(--accent)' : 'var(--line)',
                      borderRadius: '3px 3px 0 0',
                      opacity: b.count > 0 ? 1 : 0.5,
                    })}
                  />
                  <span mix={css({ fontSize: '10px', color: 'var(--muted)' })}>{b.label}</span>
                </div>
              )
            })}
          </div>
        </section>
        {t.voices.length > 0 ? (
          <section data-depth="voices" mix={css({ margin: '20px 0' })}>
            <h2 mix={css({ fontSize: '16px', margin: '0 0 8px' })}>Key voices</h2>
            <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
              {t.voices.map((v) => (
                <span
                  key={v.name}
                  mix={css({
                    fontSize: '13px',
                    border: '1px solid var(--line)',
                    background: 'var(--panel)',
                    borderRadius: '999px',
                    padding: '3px 12px',
                  })}
                >
                  {v.name} <span mix={css({ color: 'var(--muted)' })}>×{v.count}</span>
                </span>
              ))}
            </div>
          </section>
        ) : null}
        <div mix={css({ display: 'grid', gap: '10px', marginTop: '16px' })}>
          {t.filteredCount === 0 ? (
            <p mix={css({ color: 'var(--muted)' })}>
              No articles tagged {t.label}
              {fwith.map((w) => ` + ${w}`).join('')}
              {fq ? ` matching “${fq}”` : ''}.{' '}
              {fwith.map((w, i) => (
                <span key={w}>
                  {i > 0 ? ' · ' : ''}
                  <a href={linkFor({ with: removeWith(fwith, w) })} mix={css({ color: 'var(--accent)' })}>
                    remove {w} ✕
                  </a>
                </span>
              ))}
              {fq ? (
                <span>
                  {' '}· <a href={linkFor({ q: '' })} mix={css({ color: 'var(--accent)' })}>remove “{fq}” ✕</a>
                </span>
              ) : null}{' '}
              <a href={self} mix={css({ color: 'var(--accent)' })}>Clear all</a>
            </p>
          ) : null}          {t.items.map((item) => (
            <article
              key={item.id}
              mix={css({ border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '12px', padding: '12px 16px' })}
            >
              <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', justifyContent: 'space-between' })}>
                <a
                  href={routes.wiki.show.href({ id: item.id })}
                  mix={css({ fontWeight: 700, color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}
                >
                  {item.headline}
                </a>
                <span mix={css({ color: 'var(--accent)', fontSize: '12.5px', whiteSpace: 'nowrap' })}>
                  {item.relevance.toFixed(2)}
                </span>
              </div>
              {item.summary && item.summary.length > 20 ? (
                <div mix={css({ color: 'var(--muted)', fontSize: '13.5px', marginTop: '4px' })}>{item.summary}</div>
              ) : null}
              {item.tags.length > 0 ? (
                <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' })}>
                  {item.tags.map((tg) => (
                    <TagChip key={tg.label} label={tg.label} relevance={tg.relevance} />
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>
        <CommandPalette />
      </Shell>
    )
  }
}
