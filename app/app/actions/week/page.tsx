import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import type { WeekDigest, WeekTheme } from '../../data/digest.ts'
import { Shell } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import { CommandPalette } from '../public/command-palette.tsx'
import { domain } from '../../domain/index.ts'
import { domainWeb } from '../../domain/web.ts'

const { DigestLead: Lead, DigestAside: Aside, DigestAfter: After } = domainWeb

export interface WeekListItem {
  week: string
  status: string
  startDay: string
  endDay: string
  articleCount: number
  notes: string[]
  themeCount: number
}

export function WeekIndexPage(handle: Handle<{ items: WeekListItem[]; head: HeadMeta }>) {
  return () => (
    <Shell head={handle.props.head}>
      <p mix={css({ color: 'var(--muted)', fontSize: '13.5px' })}>rssWiki / {domain.site.digest.title}</p>
      <h1 mix={css({ fontSize: '40px', margin: '2px 0', letterSpacing: '-0.02em' })}>{domain.site.digest.title}</h1>
      <p mix={css({ color: 'var(--muted)', margin: '4px 0 0', fontSize: '14px', maxWidth: '68ch' })}>
        {domain.site.digest.intro}
      </p>
      <div mix={css({ display: 'grid', gap: '12px', marginTop: '22px' })}>
        {handle.props.items.map((w) => (
          <a
            key={w.week}
            href={routes.week.show.href({ id: w.week })}
            mix={css({ display: 'block', border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '10px', padding: '14px 16px', textDecoration: 'none', color: 'inherit' })}
          >
            <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', flexWrap: 'wrap' })}>
              <strong mix={css({ fontSize: '17px' })}>{w.week}</strong>
              <span mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
                {w.startDay} → {w.endDay}
              </span>
              {w.status !== 'published' ? (
                <span mix={css({ fontSize: '11px', fontWeight: 800, color: 'var(--gold)', border: '1px solid var(--gold)', borderRadius: '5px', padding: '0 6px' })}>draft</span>
              ) : null}
            </div>
            <div mix={css({ color: 'var(--muted)', fontSize: '13px', marginTop: '4px' })}>
              {[`${w.articleCount} articles`, ...w.notes].join(' · ')}
              {w.themeCount > 0 ? ` · ${w.themeCount} theme${w.themeCount === 1 ? '' : 's'}` : ''}
            </div>
          </a>
        ))}
        {handle.props.items.length === 0 ? (
          <p mix={css({ color: 'var(--muted)' })}>No digests yet — generate one with app/scripts/generate-week.ts.</p>
        ) : null}
      </div>
      <CommandPalette />
    </Shell>
  )
}

export function WeekPage(handle: Handle<{ digest: WeekDigest; themes: Array<WeekTheme & { articles: Array<{ id: string; headline: string }> }>; draft: boolean; prev: string; next: string; head: HeadMeta }>) {
  return () => {
    let d = handle.props.digest
    return (
      <Shell head={handle.props.head} wide>
        <nav aria-label="Breadcrumb" mix={css({ fontSize: '13.5px' })}>
          <a href={routes.week.index.href()} mix={css({ color: 'var(--muted)', textDecoration: 'none' })}>
            ← All weeks
          </a>
        </nav>
        <div mix={css({ display: 'flex', gap: '12px', alignItems: 'baseline', flexWrap: 'wrap', marginTop: '6px' })}>
          <h1 mix={css({ fontSize: '40px', margin: '2px 0', letterSpacing: '-0.02em' })}>{domain.site.digest.title}</h1>
          {handle.props.draft ? (
            <span mix={css({ fontSize: '11px', fontWeight: 800, color: 'var(--gold)', border: '1px solid var(--gold)', borderRadius: '5px', padding: '2px 8px' })}>
              draft — under review
            </span>
          ) : null}
        </div>
        <p mix={css({ color: 'var(--muted)', margin: '4px 0 0', fontSize: '14px' })}>
          {d.week} · {d.startDay} → {d.endDay} · {d.articleCount} article{d.articleCount === 1 ? '' : 's'} from {d.sourceCount} source{d.sourceCount === 1 ? '' : 's'}
        </p>
        {d.topics.length > 0 ? (
          <div mix={css({ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '14px' })}>
            {d.topics.map((t) => (
              <a
                key={t.label}
                href={routes.topics.show.href({ tag: t.label })}
                mix={css({ fontSize: '12.5px', borderRadius: '999px', padding: '5px 12px', textDecoration: 'none', border: '1px solid var(--line)', color: 'var(--ink)' })}
              >
                {t.label} <span mix={css({ color: 'var(--muted)' })}>×{t.count}</span>
              </a>
            ))}
          </div>
        ) : null}

        {handle.props.themes.length > 0 ? (
          <section aria-label="Themes" mix={css({ marginTop: '22px' })}>
            <h2 mix={css({ fontSize: '17px', margin: '0 0 10px' })}>Themes</h2>
            <div mix={css({ display: 'grid', gap: '12px' })}>
              {handle.props.themes.map((t, i) => (
                <article key={i} mix={css({ border: '1px solid var(--accent)', borderRadius: '10px', padding: '14px 16px', background: 'var(--panel)' })}>
                  <h3 mix={css({ fontSize: '16px', margin: '0 0 6px' })}>{t.title}</h3>
                  <p mix={css({ fontSize: '14px', color: 'var(--ink)', margin: '0 0 8px', whiteSpace: 'pre-wrap' })}>{t.body}</p>
                  {t.articles.length > 0 ? (
                    <div mix={css({ display: 'grid', gap: '4px' })}>
                      {t.articles.map((a) => (
                        <a key={a.id} href={routes.wiki.show.href({ id: a.id })} mix={css({ fontSize: '12.5px', color: 'var(--accent)', textDecoration: 'none' })}>
                          → {a.headline}
                        </a>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {Lead ? <Lead digest={d} /> : null}

        <div mix={css({ display: 'grid', gap: '26px', gridTemplateColumns: Aside ? 'minmax(0, 7fr) minmax(0, 5fr)' : 'minmax(0, 1fr)', marginTop: '22px', '@media (max-width: 900px)': { gridTemplateColumns: '1fr' } })}>
          <section aria-label="Claims">
            <h2 mix={css({ fontSize: '17px', margin: '0 0 10px' })}>Top claims</h2>            <div mix={css({ display: 'grid', gap: '8px' })}>
              {d.topClaims.map((c, i) => (
                <div key={i} mix={css({ border: '1px solid var(--line)', borderRadius: '10px', padding: '8px 12px', fontSize: '13.5px' })}>
                  <div>“{c.text}”</div>
                  <a href={routes.wiki.show.href({ id: c.articleId })} mix={css({ color: 'var(--muted)', fontSize: '12.5px', textDecoration: 'none' })}>
                    {c.headline}
                  </a>
                </div>
              ))}
              {d.topClaims.length === 0 ? <p mix={css({ color: 'var(--muted)', fontSize: '13.5px' })}>No claims this week.</p> : null}
            </div>
            {d.cited.length > 0 ? (
              <>
                <h2 mix={css({ fontSize: '17px', margin: '18px 0 10px' })}>Most cited</h2>
                <div mix={css({ display: 'grid', gap: '6px' })}>
                  {d.cited.map((c) => (
                    <div key={c.id} mix={css({ fontSize: '13.5px' })}>
                      <a href={routes.wiki.show.href({ id: c.id })} mix={css({ color: 'var(--ink)', textDecoration: 'none' })}>
                        {c.headline}
                      </a>{' '}
                      <span mix={css({ color: 'var(--muted)', fontSize: '12px' })}>×{c.cites}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </section>
          {Aside ? <Aside digest={d} /> : null}
        </div>

        {After ? <After digest={d} /> : null}

        <section aria-label="Stories" mix={css({ marginTop: '22px' })}>
          <h2 mix={css({ fontSize: '17px', margin: '0 0 10px' })}>All stories ({d.stories.length})</h2>
          <div mix={css({ display: 'grid', gap: '6px' })}>
            {d.stories.map((s) => (
              <div key={s.id} mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', fontSize: '13.5px' })}>
                <a href={routes.wiki.show.href({ id: s.id })} mix={css({ color: 'var(--ink)', textDecoration: 'none' })}>
                  {s.headline}
                </a>
                <span mix={css({ color: 'var(--muted)', fontSize: '12px', marginLeft: 'auto', whiteSpace: 'nowrap' })}>
                  {s.source} · {s.day}
                </span>
              </div>
            ))}
          </div>
        </section>

        <nav aria-label="Weeks" mix={css({ display: 'flex', gap: '14px', marginTop: '26px', fontSize: '14px' })}>
          <a href={routes.week.show.href({ id: handle.props.prev })} mix={css({ color: 'var(--accent)', textDecoration: 'none' })}>
            ← {handle.props.prev}
          </a>
          <a href={routes.week.index.href()} mix={css({ color: 'var(--muted)', textDecoration: 'none' })}>
            All weeks
          </a>
          <a href={routes.week.show.href({ id: handle.props.next })} mix={css({ color: 'var(--accent)', textDecoration: 'none' })}>
            {handle.props.next} →
          </a>
        </nav>
        <CommandPalette />
      </Shell>
    )
  }
}
