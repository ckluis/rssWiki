import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import { OutboundLink, Shell, TagChip } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import { CommandPalette } from '../public/command-palette.tsx'
import { toAixMarkdown } from '../../utils/aix.ts'
import { domain } from '../../domain/index.ts'

interface IndexItem {
  article: { id: string; headline: string; summary: string | null; url_canonical: string; sourceName: string | null; published_at: number | null }
  tags: Array<{ label: string; relevance: number }>
}

interface IndexProps {
  items: IndexItem[]
  page: number
  totalPages: number
  total: number
  head: HeadMeta
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function WikiIndexPage(handle: Handle<IndexProps>) {
  return () => (
    <Shell title={`Wiki — ${domain.site.title}`} head={handle.props.head}>
      <h1 mix={css({ fontSize: '26px', margin: '4px 0 4px' })}>Wiki</h1>
      <p mix={css({ color: 'var(--muted)', marginTop: 0 })}>
        Compiled articles with topical-relevance tags. Tags carry a 0–1 score — the same signal
        cmd+k ranks on and AIX exports. Every entry links back to its original.{' '}
        <a href={routes.search.href()} mix={css({ color: 'var(--accent)' })}>Advanced search →</a>
      </p>
      <p mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
        {handle.props.total.toLocaleString()} articles · page {handle.props.page} of {handle.props.totalPages}
      </p>
      <div mix={css({ display: 'grid', gap: '10px' })}>
        {handle.props.items.map((item) => (
          <article
            key={item.article.id}
            mix={css({
              border: '1px solid var(--line)',
              background: 'var(--panel)',
              borderRadius: '12px',
              padding: '12px 16px',
            })}
          >
            <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', justifyContent: 'space-between' })}>
              <a
                href={routes.wiki.show.href({ id: item.article.id })}
                mix={css({ fontWeight: 700, color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}
              >
                {item.article.headline}
              </a>
              <OutboundLink href={item.article.url_canonical} label={`↗ ${domainOf(item.article.url_canonical)}`} />
            </div>
            {item.article.summary && item.article.summary.length > 20 ? (
              <div mix={css({ color: 'var(--muted)', fontSize: '13.5px', margin: '4px 0 8px' })}>
                {item.article.summary}
              </div>
            ) : null}
            <div mix={css({ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' })}>
              <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
                {item.tags.map((t) => (
                  <TagChip key={t.label} label={t.label} relevance={t.relevance} />
                ))}
              </div>
              <span mix={css({ color: 'var(--muted)', fontSize: '12px', whiteSpace: 'nowrap' })}>
                {item.article.sourceName ?? domainOf(item.article.url_canonical)}
                {item.article.published_at ? ` · ${new Date(item.article.published_at).toISOString().slice(0, 10)}` : ''}
              </span>
            </div>
          </article>
        ))}
        {handle.props.items.length === 0 ? (
          <p mix={css({ color: 'var(--muted)' })}>
            Wiki is empty. Add a source, then seed articles via the reader pipeline.
          </p>
        ) : null}
      </div>
      <nav
        aria-label="Wiki pages"
        mix={css({ display: 'flex', gap: '12px', alignItems: 'center', marginTop: '18px', color: 'var(--muted)', fontSize: '14px' })}
      >
        {handle.props.page > 1 ? (
          <a href={`${routes.wiki.index.href()}?page=${handle.props.page - 1}`} mix={css({ color: 'var(--accent)' })}>
            ← Newer
          </a>
        ) : (
          <span>← Newer</span>
        )}
        <span>
          Page {handle.props.page} of {handle.props.totalPages}
        </span>
        {handle.props.page < handle.props.totalPages ? (
          <a href={`${routes.wiki.index.href()}?page=${handle.props.page + 1}`} mix={css({ color: 'var(--accent)' })}>
            Older →
          </a>
        ) : (
          <span>Older →</span>
        )}
      </nav>
      <CommandPalette />
    </Shell>
  )
}

interface ShowProps {
  article: {
    id: string
    headline: string
    summary: string | null
    body_text: string | null
    url_canonical: string
    published_at: number | null
    fetch_status: string
    cover_image: string | null
  }
  sourceName: string | null
  /** Only the owner gets the full text: it belongs to the publisher. */
  owner: boolean
  tags: Array<{ label: string; relevance: number }>
  claims: Array<{ id: number; text: string; stance: string; quote: string | null }>
  related: Array<{ id: string; headline: string; rel: string }>
  images: Array<{ url: string; alt: string | null }>
  head: HeadMeta
}

function fmtDate(ms: number | null): string {
  if (!ms) return 'date unknown'
  return new Date(ms).toISOString().slice(0, 10)
}

/** Stored as 'fact', but nothing checked it: it is only not an opinion or a prediction. */
export const stanceLabel = (stance: string) => (stance === 'fact' ? 'statement' : stance)

const stanceColor: Record<string, string> = { fact: 'var(--accent)', opinion: '#e0b34c', prediction: '#7cb8e0' }

const brokerGridStyle = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 7fr)',
  gap: '28px',
  alignItems: 'start',
  '@media (max-width: 1020px)': { gridTemplateColumns: '1fr' },
})

export function WikiShowPage(handle: Handle<ShowProps>) {
  return () => {
    let a = handle.props.article
    let aix = toAixMarkdown({
      id: a.id,
      headline: a.headline,
      urlCanonical: a.url_canonical,
      summary: a.summary,
      tags: handle.props.tags.map((t) => ({ prefLabel: t.label, relevance: t.relevance })),
      links: handle.props.related.slice(0, 8).map((r) => ({ rel: r.rel, to: r.id })),
      sourceUrl: a.url_canonical,
      generatedAt: new Date().toISOString(),
    })
    return (
      <Shell title={`${a.headline} — ${domain.site.title}`} wide head={handle.props.head}>
        <nav aria-label="Breadcrumb" mix={css({ margin: 0, fontSize: '13.5px', color: 'var(--muted)' })}>
          <a href={routes.wiki.index.href()} mix={css({ color: 'var(--muted)' })}>
            Wiki
          </a>{' '}
          / <span aria-current="page">{a.headline.length > 60 ? `${a.headline.slice(0, 60)}…` : a.headline}</span>
        </nav>
        <h1 mix={css({ fontSize: '28px', margin: '6px 0' })}>{a.headline}</h1>
        <article>
        <p mix={css({ color: 'var(--muted)', fontSize: '13.5px', display: 'flex', gap: '12px', flexWrap: 'wrap' })}>
          <span>{handle.props.sourceName ?? 'unknown source'} · {fmtDate(a.published_at)}</span>
          <span>fetch: {a.fetch_status}</span>
          <OutboundLink href={a.url_canonical} />
        </p>
        {a.cover_image ? (
          <figure mix={css({ margin: '14px 0 0', maxWidth: '720px' })}>
            <img
              src={a.cover_image}
              alt={a.headline}
              loading="lazy"
              {...{ onerror: 'this.remove()' }}
              mix={css({ maxWidth: '100%', height: 'auto', borderRadius: '12px', border: '1px solid var(--line)' })}
            />
            <figcaption mix={css({ color: 'var(--muted)', fontSize: '12px', marginTop: '4px' })}>
              Cover, hotlinked from the publisher — never hosted here.
            </figcaption>
          </figure>
        ) : null}
        <div mix={brokerGridStyle}>
          <div mix={css({ minWidth: 0 })}>
            <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '12px 0' })}>
              {handle.props.tags.map((t) => (
                <TagChip key={t.label} label={t.label} relevance={t.relevance} />
              ))}
            </div>
            {a.summary && a.summary.length > 20 ? <p>{a.summary}</p> : null}
            {a.body_text && a.summary && a.summary.length > 20 ? null : a.body_text ? (
              <blockquote mix={css({ borderLeft: '3px solid var(--line)', margin: '16px 0', padding: '4px 14px', color: 'var(--muted)', fontSize: '14px' })}>
                {a.body_text.slice(0, 600)}{a.body_text.length > 600 ? '…' : ''}
              </blockquote>
            ) : (
              <p mix={css({ color: 'var(--muted)', fontSize: '13.5px' })}>
                Full text not fetched ({a.fetch_status}) — claims and entities derive after a successful fetch.
              </p>
            )}
            <h2 mix={css({ fontSize: '18px' })}>Derived claims ({handle.props.claims.length})</h2>            {handle.props.claims.length > 0 ? (
              <ul mix={css({ display: 'grid', gap: '8px', paddingLeft: '20px' })}>
                {handle.props.claims.map((c) => (
                  <li key={c.id}>
                    <span
                      mix={css({
                        display: 'inline-block',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: stanceColor[c.stance] ?? 'var(--muted)',
                        border: '1px solid var(--line)',
                        borderRadius: '6px',
                        padding: '1px 7px',
                        marginRight: '8px',
                      })}
                    >
                      {stanceLabel(c.stance)}
                    </span>
                    {c.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p mix={css({ color: 'var(--muted)', fontSize: '13.5px' })}>No claims yet — run the ingest with bodies.</p>
            )}
            {handle.props.images.length > 0 ? (
              <div mix={css({ marginTop: '18px' })}>
                <h2 mix={css({ fontSize: '18px' })}>Publisher images ({handle.props.images.length})</h2>
                <div mix={css({ display: 'flex', gap: '10px', flexWrap: 'wrap' })}>
                  {handle.props.images.map((img) => (
                    <img
                      key={img.url}
                      src={img.url}
                      alt={img.alt || `Illustration for ${a.headline}`}
                      loading="lazy"
                      {...{ onerror: 'this.remove()' }}
                      mix={css({ maxWidth: '220px', height: 'auto', borderRadius: '10px', border: '1px solid var(--line)' })}
                    />
                  ))}
                </div>
                <p mix={css({ color: 'var(--muted)', fontSize: '12px' })}>
                  Hotlinked from the publisher — blocked images remove themselves silently.
                </p>
              </div>
            ) : null}
          </div>
          <aside mix={css({ minWidth: 0 })}>
            <div mix={css({ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '12px 0 8px' })}>
              <span mix={css({ fontSize: '13px', color: 'var(--muted)' })}>Reader view</span>
              <OutboundLink href={a.url_canonical} label="Pop out ↗" />
            </div>
            {!handle.props.owner ? (
              <div mix={css({ border: '1px dashed var(--line)', borderRadius: '12px', padding: '24px', color: 'var(--muted)', fontSize: '14px' })}>
                The full text belongs to its publisher, so it is shown only to this wiki's owner. Open the original to read on.
              </div>
            ) : a.body_text && a.body_text.length > 500 ? (
              <div mix={css({ border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--panel)', padding: '6px 18px', maxHeight: '78vh', overflow: 'auto', position: 'sticky', top: '70px' })}>
                {a.body_text.split('\n\n').slice(0, 40).map((para, i) => (
                  <p key={i} mix={css({ fontSize: '14.5px', lineHeight: 1.7 })}>{para}</p>
                ))}
              </div>
            ) : (
              <div mix={css({ border: '1px dashed var(--line)', borderRadius: '12px', padding: '24px', color: 'var(--muted)', fontSize: '14px' })}>
                Full text {a.fetch_status === 'ok' ? 'was too thin to show' : `couldn't be fetched (${a.fetch_status})`} — pop out ↗ to read the original.
              </div>
            )}
          </aside>
        </div>
        </article>
        <h2 mix={css({ fontSize: '18px' })}>Related in wiki ({handle.props.related.length})</h2>
        {handle.props.related.length > 0 ? (
          <ul>
            {handle.props.related.map((r) => (
              <li key={r.id}>
                <a href={routes.wiki.show.href({ id: r.id })} mix={css({ color: 'var(--ink)' })}>
                  {r.headline}
                </a>{' '}
                <span mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>· {r.rel}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p mix={css({ color: 'var(--muted)', fontSize: '13.5px' })}>No relations yet — shared entities create them.</p>
        )}
        <details mix={css({ marginTop: '24px', border: '1px solid var(--line)', borderRadius: '10px', padding: '10px 14px' })}>
          <summary mix={css({ cursor: 'pointer', fontSize: '13.5px', color: 'var(--muted)' })}>
            AIX / OKF bundle source (how this entry is stored)
          </summary>
          <pre mix={css({ fontSize: '12px', overflow: 'auto', whiteSpace: 'pre-wrap' })}>{aix}</pre>
        </details>
        <CommandPalette />
      </Shell>
    )
  }
}
