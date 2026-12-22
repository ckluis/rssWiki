import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../routes.ts'
import { Kbd, Shell } from '../ui/shell.tsx'
import type { HeadMeta } from '../ui/shell.tsx'
import { CommandPalette } from './public/command-palette.tsx'
import { domain } from '../domain/index.ts'

const NOINDEX: HeadMeta = { noindex: true }

// Branded 404: unknown paths, topics, and articles all land here with a way
// forward instead of a dead end.
export function NotFoundPage(handle: Handle<{ what: string }>) {
  return () => (
    <Shell title={`Not found — ${domain.site.title}`} head={NOINDEX}>
      <h1 mix={css({ fontSize: '30px', margin: '24px 0 6px' })}>Not here (yet)</h1>
      <p mix={css({ color: 'var(--muted)', maxWidth: '60ch' })}>
        {handle.props.what} — {domain.site.notFoundHint} Try searching, or
        paste any link into <Kbd>⌘K</Kbd> to add what's missing.
      </p>
      <div mix={css({ display: 'flex', gap: '10px', marginTop: '18px', flexWrap: 'wrap' })}>
        <a href={routes.topics.index.href()} mix={primaryBtnStyle}>
          Browse topics
        </a>
        <a href={routes.wiki.index.href()} mix={ghostBtnStyle}>
          Browse the wiki
        </a>
        <a href={routes.search.href()} mix={ghostBtnStyle}>
          Search
        </a>
      </div>
      <CommandPalette />
    </Shell>
  )
}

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
