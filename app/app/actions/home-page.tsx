import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../routes.ts'
import { Kbd, Shell, TagChip } from '../ui/shell.tsx'
import { CommandPalette } from './public/command-palette.tsx'
import type { HomeStats } from '../data/queries.ts'
import type { WeekEpisode } from '../data/digest.ts'
import type { HeadMeta } from '../ui/shell.tsx'
import { domain } from '../domain/index.ts'

const { site } = domain
const { members } = site

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function monthLabel(yyyyMm: string): string {
  // Never via new Date('YYYY-MM-01'): that parses as UTC midnight and
  // renders the previous month in US timezones.
  let m = Number(yyyyMm.slice(5, 7))
  return MONTH_SHORT[m >= 1 && m <= 12 ? m - 1 : 0]
}

function timeAgo(ms: number): string {
  let mins = Math.max(1, Math.round((Date.now() - ms) / 60000))
  if (mins < 60) return `${mins}m ago`
  let hours = Math.round(mins / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export function HomePage(handle: Handle<{ stats: HomeStats; range: number; episodes: { current: WeekEpisode; last: WeekEpisode | null }; head: HeadMeta }>) {
  return () => {
    let s = handle.props.stats
    let range = handle.props.range === 3 || handle.props.range === 6 ? handle.props.range : 12
    let rangeHref = (n: number) => (n === 12 ? '/' : `/?range=${n}`)
    let maxVol = Math.max(1, ...s.siteHistogram.map((b) => b.count))
    return (
      <Shell title={`${site.title} — ${site.tagline}`} wide head={handle.props.head}>
        <section mix={css({ padding: '28px 0 8px' })}>
          <p mix={css({ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--muted)' })}>
            <span mix={liveDotStyle} /> Personal knowledge compiler · live
          </p>
          <h1 mix={heroStyle}>
            {site.hero.line1}<br />
            <span mix={css({ color: 'var(--accent)' })}>{site.hero.line2}</span>
          </h1>
          <p mix={css({ color: 'var(--muted)', maxWidth: '64ch', fontSize: '16px' })}>
            {site.hero.body}
          </p>
          <div mix={css({ display: 'flex', gap: '10px', marginTop: '18px', flexWrap: 'wrap' })}>
            <a href={routes.sources.index.href()} mix={primaryBtnStyle}>
              ＋ Add a source
            </a>
            <a href={routes.wiki.index.href()} mix={ghostBtnStyle}>
              Browse the wiki
            </a>
          </div>
          <p mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
            …or paste any URL into <Kbd>⌘K</Kbd> to add it.
          </p>
        </section>

        <section aria-label="Live stats" mix={css({ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '10px', margin: '26px 0', '@media (max-width: 760px)': { gridTemplateColumns: 'repeat(2, 1fr)' } })}>
          <Stat value={s.articles} label="articles" />
          <Stat value={s.topics} label="ontology topics" />
          <Stat value={s.claims} label="derived claims" />
          <Stat value={s.links} label="relations" />
          <Stat value={s.sources} label="sources" />
        </section>
        <p mix={css({ color: 'var(--muted)', fontSize: '12.5px', marginTop: '-14px' })}>
          fetch health: {s.fetchOk} bodies ok · {s.fetchBlocked} blocked by publishers
        </p>

        <section aria-label={site.digest.homeTitle} mix={css({ marginTop: '26px' })}>
          <SectionHead title={site.digest.homeTitle} sub="the weekly digest" href={routes.week.index.href()} link="all weeks" />
          <div mix={css({ display: 'grid', gap: '12px', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', '@media (max-width: 760px)': { gridTemplateColumns: '1fr' } })}>
            <EpisodeCard
              eyebrow="This week so far"
              live
              episode={handle.props.episodes.current}
              href={routes.week.show.href({ id: handle.props.episodes.current.week })}
            />
            {handle.props.episodes.last ? (
              <EpisodeCard
                eyebrow="Last week"
                live={false}
                episode={handle.props.episodes.last!}
                href={routes.week.show.href({ id: handle.props.episodes.last!.week })}
              />
            ) : null}
          </div>
        </section>

        <div mix={css({ display: 'grid', gridTemplateColumns: members ? 'minmax(0, 7fr) minmax(0, 5fr)' : 'minmax(0, 1fr)', gap: '22px', marginTop: '26px', '@media (max-width: 900px)': { gridTemplateColumns: '1fr' } })}>
          <section aria-label="Fresh" mix={css({ minWidth: 0 })}>
            <SectionHead title="Fresh" sub="ingested in the last 48 hours" href={routes.wiki.index.href()} link="all articles" />
            <div mix={css({ display: 'grid', gap: '10px' })}>
              {s.fresh.map((a) => (
                <div key={a.id} mix={cardStyle}>
                  <div mix={css({ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'baseline' })}>
                    <a href={routes.wiki.show.href({ id: a.id })} mix={titleLinkStyle}>
                      {a.headline}
                    </a>
                    <span mix={css({ color: 'var(--muted)', fontSize: '12px', whiteSpace: 'nowrap' })}>{timeAgo(a.fetchedAt)}</span>
                  </div>
                  <div mix={css({ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' })}>
                    {a.tags.map((t) => (
                      <TagChip key={t.label} label={t.label} relevance={t.relevance} />
                    ))}
                  </div>
                </div>
              ))}
              {s.fresh.length === 0 ? (
                <p mix={css({ color: 'var(--muted)' })}>Quiet stretch — nothing new in 48 hours. The hourly poll refills this.</p>
              ) : null}
            </div>
          </section>
          {members ? (
            <section aria-label={members.title} mix={css({ minWidth: 0 })}>
              <SectionHead title={members.title} sub={members.sub} href={routes.topics.index.href()} link="all topics" />
              <p mix={css({ margin: '0 0 10px' })}>
                <a href={members.href} mix={css({ color: 'var(--accent)', fontSize: '13px' })}>
                  {members.link}
                </a>
              </p>
              <ol mix={css({ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' })}>
                {s.members.map((m, i) => (
                  <li key={m.label} mix={cardStyle}>
                    <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline' })}>
                      <span mix={css({ fontSize: '13px', fontWeight: 800, color: 'var(--accent)', fontVariantNumeric: 'tabular-nums', minWidth: '20px' })}>
                        {i + 1}
                      </span>
                      <a
                        href={routes.topics.show.href({ tag: m.label })}
                        title={m.latestHeadline ?? m.label}
                        mix={css({ fontWeight: 700, color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}
                      >
                        {m.label}
                      </a>
                      <span mix={css({ marginLeft: 'auto', color: 'var(--muted)', fontSize: '12px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })}>
                        ×{m.count.toLocaleString()}
                      </span>
                    </div>
                    <div mix={css({ color: 'var(--muted)', fontSize: '12px', marginTop: '2px', paddingLeft: '30px' })}>
                      active {timeAgo(m.latestAt)}
                      {m.latestHeadline ? ` — ${m.latestHeadline.length > 60 ? `${m.latestHeadline.slice(0, 60)}…` : m.latestHeadline}` : ''}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>

        <section aria-label="Featured topics" mix={css({ marginTop: '30px' })}>
          <SectionHead title="Featured topics" sub="most covered right now" href={routes.topics.index.href()} link="all topics" />
          <div mix={css({ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' })}>
            {s.featuredTopics.map((c) => (
              <article key={c.label} mix={cardStyle}>
                <div mix={css({ display: 'flex', gap: '8px', alignItems: 'baseline', justifyContent: 'space-between' })}>
                  <a
                    href={routes.topics.show.href({ tag: c.label })}
                    mix={css({ fontWeight: 800, fontSize: '16px', color: 'var(--ink)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } })}
                  >
                    {c.label}
                  </a>
                  <span mix={css({ fontSize: '20px', fontWeight: 800, color: 'var(--accent)', fontVariantNumeric: 'tabular-nums' })}>
                    {c.count.toLocaleString()}
                  </span>
                </div>
                <p mix={css({ fontSize: '13px', color: 'var(--muted)', margin: '6px 0 0' })}>
                  {c.definition.length > 140 ? `${c.definition.slice(0, 140)}…` : c.definition}
                </p>
                {c.latestHeadline ? (
                  <div mix={css({ fontSize: '12px', color: 'var(--muted)', marginTop: '6px' })}>
                    Latest: <span mix={css({ color: 'var(--ink)' })}>{c.latestHeadline.length > 70 ? `${c.latestHeadline.slice(0, 70)}…` : c.latestHeadline}</span>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>

        <section aria-label="Coverage volume" mix={css({ marginTop: '30px' })}>
          <SectionHead title="Coverage" sub={`articles per month, last ${range}`} href={routes.wiki.index.href()} link="wiki" />
          <div mix={css({ display: 'flex', gap: '8px', marginBottom: '8px' })} role="group" aria-label="Coverage time range">
            {[3, 6, 12].map((n) => (
              <a
                key={n}
                href={rangeHref(n)}
                aria-pressed={range === n ? 'true' : 'false'}
                mix={css({
                  fontSize: '12.5px',
                  border: n === range ? '1px solid var(--accent)' : '1px solid var(--line)',
                  background: n === range ? 'var(--chip)' : 'transparent',
                  borderRadius: '999px',
                  padding: '2px 12px',
                  color: n === range ? 'var(--ink)' : 'var(--muted)',
                  textDecoration: 'none',
                  fontWeight: n === range ? 700 : 400,
                })}
              >
                {n}M
              </a>
            ))}
          </div>
          <div mix={css({ display: 'flex', gap: '4px', alignItems: 'flex-end', height: '88px' })} role="img" aria-label="Monthly article volume">
            {s.siteHistogram.map((b) => (
              <div key={b.month} title={`${b.month}: ${b.count} articles`} mix={css({ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', minWidth: 0 })}>
                <span mix={css({ fontSize: '10px', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' })}>{b.count > 0 ? b.count : ''}</span>
                <div
                  mix={css({ width: '100%', background: b.count > 0 ? 'var(--accent)' : 'var(--line)', borderRadius: '3px 3px 0 0', opacity: 0.85 })}
                  style={{ height: `${Math.max(3, Math.round((b.count / maxVol) * 56))}px` }}
                />
                <span mix={css({ fontSize: '10px', color: 'var(--muted)' })}>{monthLabel(b.month)}</span>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Signal" mix={css({ marginTop: '30px' })}>
          <SectionHead title="Signal" sub="strongest extracted claims" href={routes.wiki.index.href()} link="wiki" />
          <ol mix={css({ display: 'grid', gap: '12px', margin: 0, padding: 0, listStyle: 'none' })}>
            {s.featured.map((c, i) => (
              <li key={`${c.articleId}-${i}`} mix={cardStyle}>
                <span mix={css({ fontSize: '22px', fontWeight: 800, color: 'var(--accent)', marginRight: '12px' })}>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span>
                  {c.text}{' '}
                  <a href={routes.wiki.show.href({ id: c.articleId })} mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
                    — {c.headline}
                  </a>
                </span>
              </li>
            ))}
            {s.featured.length === 0 ? <li mix={css({ color: 'var(--muted)' })}>No claims yet — ingest with bodies first.</li> : null}
          </ol>
        </section>

        <p mix={css({ color: 'var(--muted)', fontSize: '13px', marginTop: '30px', borderTop: '1px solid var(--line)', paddingTop: '16px' })}>
          Agents read this wiki too — connect over MCP (<code>npm run mcp</code> in <code>app/</code>).
        </p>
        <CommandPalette />
      </Shell>
    )
  }
}

function Stat(handle: Handle<{ value: number; label: string }>) {
  return () => (
    <div mix={css({ border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '14px', padding: '14px 16px' })}>
      <div mix={css({ fontSize: '30px', fontWeight: 800, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' })}>
        {handle.props.value}
      </div>
      <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>{handle.props.label}</div>
    </div>
  )
}

function EpisodeCard(handle: Handle<{ eyebrow: string; live: boolean; episode: WeekEpisode; href: string }>) {
  return () => {
    let e = handle.props.episode
    return (
      <a
        href={handle.props.href}
        mix={css({ display: 'block', border: '1px solid var(--accent)', background: 'var(--panel)', borderRadius: '14px', padding: '16px 18px', textDecoration: 'none', color: 'inherit' })}
      >
        <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline' })}>
          <span mix={css({ fontSize: '11px', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--accent)' })}>
            {handle.props.eyebrow}
          </span>
          {handle.props.live ? <span mix={liveDotStyle} /> : null}
          <span mix={css({ marginLeft: 'auto', color: 'var(--muted)', fontSize: '12px' })}>
            {e.startDay} → {e.endDay}
          </span>
        </div>
        <div mix={css({ fontSize: '20px', fontWeight: 800, marginTop: '6px' })}>{site.digest.label(e.week)}</div>
        <div mix={css({ color: 'var(--muted)', fontSize: '13px', marginTop: '4px' })}>
          {e.articleCount} article{e.articleCount === 1 ? '' : 's'}
          {e.notes.map((n) => ` · ${n}`).join('')}
        </div>
        {e.themes.length > 0 ? (
          <div mix={css({ fontSize: '13px', marginTop: '6px', color: 'var(--ink)' })}>“{e.themes[0]}”{e.themes.length > 1 ? ` +${e.themes.length - 1} more` : ''}</div>
        ) : null}
      </a>
    )
  }
}

function SectionHead(handle: Handle<{ title: string; sub: string; href: string; link: string }>) {
  return () => (
    <div mix={css({ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '0 0 10px' })}>
      <h2 mix={css({ fontSize: '18px', margin: 0 })}>
        {handle.props.title} <span mix={css({ color: 'var(--muted)', fontWeight: 400, fontSize: '13px' })}>· {handle.props.sub}</span>
      </h2>
      <a href={handle.props.href} mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
        {handle.props.link} →
      </a>
    </div>
  )
}

const liveDotStyle = css({
  width: '8px',
  height: '8px',
  borderRadius: '99px',
  background: 'var(--accent)',
  display: 'inline-block',
  boxShadow: '0 0 8px var(--accent)',
})

const heroStyle = css({
  fontSize: 'clamp(38px, 6vw, 64px)',
  lineHeight: 1.04,
  letterSpacing: '-0.035em',
  margin: '12px 0',
})

const cardStyle = css({
  border: '1px solid var(--line)',
  background: 'var(--panel)',
  borderRadius: '12px',
  padding: '12px 16px',
})

const titleLinkStyle = css({
  fontWeight: 700,
  color: 'var(--ink)',
  textDecoration: 'none',
  '&:hover': { textDecoration: 'underline' },
})

const primaryBtnStyle = css({
  display: 'inline-block',
  background: 'var(--accent)',
  color: '#06281a',
  fontWeight: 700,
  borderRadius: '10px',
  padding: '10px 18px',
  textDecoration: 'none',
})

const ghostBtnStyle = css({
  display: 'inline-block',
  border: '1px solid var(--line)',
  color: 'var(--ink)',
  borderRadius: '10px',
  padding: '10px 18px',
  textDecoration: 'none',
})
