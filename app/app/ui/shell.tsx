import type { Handle, RemixNode } from 'remix/ui'
import { css } from 'remix/ui'

import { Document } from '../actions/document.tsx'
import { domain } from '../domain/index.ts'
import { routes } from '../routes.ts'

export const theme = css({
  '--bg': '#0e1113',
  '--panel': '#161b1e',
  '--ink': '#e8ecee',
  '--muted': '#9aa4ab',
  '--line': '#2a3237',
  '--accent': '#4cc38a',
  '--gold': '#d9a93c',
  '--red': '#e0605e',
  '--hairline': '#222a2f',
  '--chip': '#1f2a30',
  '& *, & *::before, & *::after': { boxSizing: 'border-box' },
  margin: 0,
  minHeight: '100vh',
  background: 'var(--bg)',
  color: 'var(--ink)',
  fontFamily: "ui-sans-serif, system-ui, -apple-system, 'SF Pro Text', Inter, sans-serif",
  fontSize: '15px',
  lineHeight: 1.55,
})

export interface HeadMeta {
  description?: string
  canonical?: string
  noindex?: boolean
  ogTitle?: string
  ogDescription?: string
  ogType?: 'website' | 'article'
  ogImage?: string
  publishedAt?: number
  jsonLd?: string
}

export function Shell(handle: Handle<{ children?: RemixNode; title?: string; wide?: boolean; head?: HeadMeta }>) {
  return () => (
    <Document title={handle.props.title ?? domain.site.title} head={<SeoHead meta={handle.props.head ?? {}} />}>
      <div mix={theme}>
        <header
          mix={css({
            display: 'flex',
            gap: '16px',
            alignItems: 'center',
            padding: '14px 22px',
            borderBottom: '1px solid var(--line)',
            position: 'sticky',
            top: 0,
            background: 'var(--bg)',
            zIndex: 10,
          })}
        >
          <a
            href={routes.home.href()}
            mix={css({ fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--ink)', textDecoration: 'none' })}
          >
            {domain.site.title}
          </a>
          <nav mix={css({ display: 'flex', gap: '14px', fontSize: '14px' })}>
            <a href={routes.sources.index.href()} mix={navLinkStyle}>
              Sources
            </a>
            <a href={routes.wiki.index.href()} mix={navLinkStyle}>
              Wiki
            </a>
            <a href={routes.topics.index.href()} mix={navLinkStyle}>
              Topics
            </a>
            {domain.site.nav.map((l) => (
              <a key={l.href} href={l.href} mix={navLinkStyle}>
                {l.label}
              </a>
            ))}
            <a href={routes.week.index.href()} mix={navLinkStyle}>
              Week
            </a>
          </nav>
          <span mix={css({ marginLeft: 'auto', color: 'var(--muted)', fontSize: '13px', whiteSpace: 'nowrap', '@media (max-width: 640px)': { display: 'none' } })}>
            press <Kbd>⌘K</Kbd> to explore
          </span>
        </header>
        <main mix={css({ maxWidth: handle.props.wide ? '1440px' : '960px', margin: '0 auto', padding: '32px 22px 56px' })}>
          {handle.props.children}
        </main>
        <footer mix={css({ borderTop: '1px solid var(--line)' })}>
          <div mix={css({ maxWidth: handle.props.wide ? '1440px' : '960px', margin: '0 auto', padding: '16px 22px 28px', color: 'var(--muted)', fontSize: '12.5px', display: 'flex', gap: '6px', flexWrap: 'wrap' })}>
            <span>
              Powered by <a href="https://github.com/ckluis/rsswiki" mix={css({ color: 'var(--ink)', fontWeight: 600 })}>rssWiki</a> — the personal knowledge
              compiler.
            </span>
            <span aria-hidden="true">·</span>
            <a href="https://ckluis.github.io/rssWiki" mix={css({ color: 'var(--muted)' })}>
              Project
            </a>
            <span aria-hidden="true">·</span>
            <a href="https://github.com/ckluis/rssWiki" mix={css({ color: 'var(--muted)' })}>
              GitHub
            </a>
          </div>
        </footer>
      </div>
    </Document>
  )
}

const navLinkStyle = css({ color: 'var(--muted)', textDecoration: 'none', '&:hover': { color: 'var(--ink)' } })

function SeoHead(handle: Handle<{ meta: HeadMeta }>) {
  return () => {
    let m = handle.props.meta
    return (
      <>
        {m.description ? <meta name="description" content={m.description} /> : null}
        {m.canonical ? <link rel="canonical" href={m.canonical} /> : null}
        {m.noindex ? <meta name="robots" content="noindex, follow" /> : null}
        {m.ogTitle ? <meta property="og:title" content={m.ogTitle} /> : null}
        {m.ogDescription ? <meta property="og:description" content={m.ogDescription} /> : null}
        {m.ogType ? <meta property="og:type" content={m.ogType} /> : null}
        {m.ogImage ? <meta property="og:image" content={m.ogImage} /> : null}
        {m.ogTitle ? <meta name="twitter:card" content={m.ogImage ? 'summary_large_image' : 'summary'} /> : null}
        {m.ogTitle ? <meta name="twitter:title" content={m.ogTitle} /> : null}
        {m.ogDescription ? <meta name="twitter:description" content={m.ogDescription} /> : null}
        {m.publishedAt ? <meta property="article:published_time" content={new Date(m.publishedAt).toISOString()} /> : null}
        {m.jsonLd ? <script type="application/ld+json">{m.jsonLd}</script> : null}
      </>
    )
  }
}

export function Kbd(handle: Handle<{ children?: RemixNode }>) {
  return () => (
    <kbd
      mix={css({
        fontFamily: 'inherit',
        fontSize: '12px',
        border: '1px solid var(--line)',
        borderBottomWidth: '2px',
        borderRadius: '6px',
        padding: '1px 6px',
        background: 'var(--panel)',
      })}
    >
      {handle.props.children}
    </kbd>
  )
}

export function TagChip(handle: Handle<{ label: string; relevance: number }>) {
  return () => (
    <a
      href={routes.topics.show.href({ tag: handle.props.label })}
      title={`topical relevance ${handle.props.relevance.toFixed(2)} — open topic`}
      mix={css({
        display: 'inline-flex',
        gap: '6px',
        alignItems: 'baseline',
        fontSize: '12.5px',
        background: 'var(--chip)',
        border: '1px solid var(--line)',
        borderRadius: '999px',
        padding: '2px 10px',
        color: 'var(--ink)',
        whiteSpace: 'nowrap',
        textDecoration: 'none',
        '&:hover': { borderColor: 'var(--accent)' },
      })}
    >
      {handle.props.label}
      <span mix={css({ color: 'var(--accent)', fontVariantNumeric: 'tabular-nums' })}>
        {handle.props.relevance.toFixed(2)}
      </span>
    </a>
  )
}

export function OutboundLink(handle: Handle<{ href: string; label?: string }>) {
  return () => (
    <a
      href={handle.props.href}
      target="_blank"
      rel="noreferrer noopener"
      mix={css({
        color: 'var(--accent)',
        fontSize: '13.5px',
        textDecoration: 'none',
        whiteSpace: 'nowrap',
        '&:hover': { textDecoration: 'underline' },
      })}
    >
      {handle.props.label ?? 'Read original ↗'}
    </a>
  )
}
