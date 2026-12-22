import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import { Shell, TagChip } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import { CommandPalette } from '../public/command-palette.tsx'
import type { SearchFacets, SearchHit } from '../../data/queries.ts'
import { domain } from '../../domain/index.ts'

function fmtDate(ms: number | null): string {
  if (!ms) return ''
  return new Date(ms).toISOString().slice(0, 10)
}

function withParams(base: string, params: Record<string, string>): string {
  let url = new URL(base, 'http://x')
  for (let [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v)
  }
  return url.pathname + url.search
}

export function SearchPage(handle: Handle<{ q: string; from: string; tag: string; hits: SearchHit[]; facets: SearchFacets; head: HeadMeta }>) {
  return () => {
    let { q, from, tag, hits, facets } = handle.props
    let filtered = from || tag
    return (
      <Shell title={q ? `“${q}” — Search — ${domain.site.title}` : `Search — ${domain.site.title}`} head={handle.props.head}>
        <h1 mix={css({ fontSize: '26px', margin: '4px 0 12px' })}>Search</h1>
        <form
          method="get"
          action={routes.search.href()}
          mix={css({ display: 'flex', gap: '8px', marginBottom: '6px' })}
        >
          <input
            name="q"
            value={q}
            placeholder="Search articles…  (from:source filters by outlet)"
            autocomplete="off"
            mix={css({
              font: 'inherit',
              flex: '1 1 auto',
              color: 'var(--ink)',
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: '10px',
              padding: '10px 14px',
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
              padding: '10px 18px',
              cursor: 'pointer',
            })}
          >
            Search
          </button>
        </form>
        {filtered ? (
          <p mix={css({ fontSize: '13px', color: 'var(--muted)' })}>
            Filters:{' '}
            {from ? (
              <span>
                from:<strong>{from}</strong>{' '}
                <a href={withParams(routes.search.href(), { q, tag })} mix={css({ color: 'var(--accent)' })}>✕</a>{' '}
              </span>
            ) : null}
            {tag ? (
              <span>
                tag:<strong>{tag}</strong>{' '}
                <a href={withParams(routes.search.href(), { q, from })} mix={css({ color: 'var(--accent)' })}>✕</a>
              </span>
            ) : null}
          </p>
        ) : null}
        <div mix={css({ display: 'grid', gridTemplateColumns: 'minmax(0, 7fr) minmax(0, 3fr)', gap: '22px', marginTop: '14px', '@media (max-width: 860px)': { gridTemplateColumns: '1fr' } })}>
          <div mix={css({ minWidth: 0 })}>
            <p mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
              {hits.length} result{hits.length === 1 ? '' : 's'}
              {q ? (
                <span>
                  {' '}for “<strong>{q}</strong>”
                </span>
              ) : null}
            </p>
            <div mix={css({ display: 'grid', gap: '10px' })}>
              {hits.map((h) => (
                <div key={h.id} mix={css({ border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '12px', padding: '12px 16px' })}>
                  <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', justifyContent: 'space-between' })}>
                    <a href={routes.wiki.show.href({ id: h.id })} mix={css({ fontWeight: 700, color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}>
                      {h.headline}
                    </a>
                    <span mix={css({ color: 'var(--accent)', fontSize: '12.5px', whiteSpace: 'nowrap' })}>{h.score.toFixed(2)}</span>
                  </div>
                  <div mix={css({ color: 'var(--muted)', fontSize: '12.5px', margin: '4px 0' })}>
                    {h.sourceName ? <strong>{h.sourceName}</strong> : null}
                    {h.sourceName && (h.domain || h.publishedAt) ? ' · ' : null}
                    {h.domain ?? ''}{h.domain && h.publishedAt ? ' · ' : ''}{fmtDate(h.publishedAt)}
                  </div>
                  {h.summary && h.summary.length > 20 ? (
                    <div mix={css({ color: 'var(--muted)', fontSize: '13.5px', margin: '4px 0 8px' })}>{h.summary}</div>
                  ) : null}
                  <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
                    {h.tags.map((t) => (
                      <TagChip key={t.label} label={t.label} relevance={t.relevance} />
                    ))}
                  </div>
                </div>
              ))}
              {hits.length === 0 ? <p mix={css({ color: 'var(--muted)' })}>No matches — try fewer words, or browse <a href={routes.topics.index.href()} mix={css({ color: 'var(--accent)' })}>topics</a>.</p> : null}
            </div>
          </div>
          <aside mix={css({ minWidth: 0 })}>
            <h2 mix={css({ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--muted)' })}>Sources</h2>
            <ul mix={css({ listStyle: 'none', margin: '0 0 18px', padding: 0, display: 'grid', gap: '6px' })}>
              {facets.sources.map((s) => (
                <li key={s.name}>
                  <a
                    href={withParams(routes.search.href(), { q, tag, from: s.name })}
                    mix={css({
                      display: 'flex',
                      justifyContent: 'space-between',
                      border: '1px solid var(--line)',
                      background: from === s.name ? 'var(--chip)' : 'var(--panel)',
                      borderRadius: '10px',
                      padding: '7px 12px',
                      color: 'var(--ink)',
                      textDecoration: 'none',
                      fontSize: '13.5px',
                      '&:hover': { borderColor: 'var(--accent)' },
                    })}
                  >
                    <span>{s.name}</span>
                    <span mix={css({ color: 'var(--muted)' })}>×{s.count}</span>
                  </a>
                </li>
              ))}
              {facets.sources.length === 0 ? <li mix={css({ color: 'var(--muted)', fontSize: '13px' })}>—</li> : null}
            </ul>
            <h2 mix={css({ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--muted)' })}>Topics</h2>
            <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
              {facets.topics.map((t) => (
                <a
                  key={t.label}
                  href={withParams(routes.search.href(), { q, from, tag: t.label })}
                  mix={css({
                    fontSize: '12.5px',
                    border: '1px solid var(--line)',
                    background: tag === t.label ? 'var(--chip)' : 'var(--panel)',
                    borderRadius: '999px',
                    padding: '3px 11px',
                    color: 'var(--ink)',
                    textDecoration: 'none',
                    '&:hover': { borderColor: 'var(--accent)' },
                  })}
                >
                  {t.label} <span mix={css({ color: 'var(--muted)' })}>×{t.count}</span>
                </a>
              ))}
            </div>
          </aside>
        </div>
        <CommandPalette />
      </Shell>
    )
  }
}
