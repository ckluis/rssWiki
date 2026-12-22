import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import { Kbd, Shell } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import { CommandPalette } from '../public/command-palette.tsx'
import type { FailedItem, QueueCounts, QueuedItem } from '../../data/queue.ts'
import { domain } from '../../domain/index.ts'

interface QueueProps {
  stats: QueueCounts
  pending: QueuedItem[]
  failed: FailedItem[]
  sourceName: Record<number, string>
  notice: string | null
  head: HeadMeta
}

function ageAgo(ms: number): string {
  let mins = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (mins < 60) return `${mins}m ago`
  let hours = Math.round(mins / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function QueuePage(handle: Handle<QueueProps>) {
  return () => {
    let s = handle.props.stats
    return (
      <Shell title={`Ingest queue — ${domain.site.title}`} head={handle.props.head}>
        <h1 mix={css({ fontSize: '26px', margin: '4px 0 4px' })}>Ingest queue</h1>
        <p mix={css({ color: 'var(--muted)', marginTop: 0 })}>
          What discovery found and what still needs processing. The hourly poll fills this;
          drains run here, via <Kbd>⌘K</Kbd> ingest, or the MCP <code>queue_process</code> tool.
        </p>
        {handle.props.notice ? (
          <p role="status" mix={css({ border: '1px solid var(--accent)', borderRadius: '10px', padding: '10px 14px', fontSize: '14px' })}>
            {handle.props.notice}
          </p>
        ) : null}
        <section aria-label="Queue stats" mix={css({ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '10px', margin: '18px 0', '@media (max-width: 760px)': { gridTemplateColumns: 'repeat(2, 1fr)' } })}>
          <Stat value={s.pending} label="pending" />
          <Stat value={s.done} label="processed" />
          <Stat value={s.failed} label="failed" />
          <Stat value={s.skipped} label="skipped" />
          <Stat value={s.processing} label="processing" />
        </section>
        <div mix={css({ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '6px' })}>
          <form method="post" action={routes.queue.process.href()}>
            <button type="submit" mix={primaryBtnStyle}>
              Process next 5
            </button>
          </form>
          {s.failed > 0 ? (
            <form method="post" action={routes.queue.retry.href()}>
              <button type="submit" mix={ghostBtnStyle}>
                Retry {Math.min(s.failed, 5)} failed
              </button>
            </form>
          ) : null}
        </div>
        <h2 mix={css({ fontSize: '18px', margin: '22px 0 10px' })}>Pending ({s.pending})</h2>
        {handle.props.pending.length > 0 ? (
          <ul mix={listStyle}>
            {handle.props.pending.map((item) => (
              <li key={item.id} mix={cardStyle}>
                <div mix={css({ fontWeight: 600 })}>
                  {item.title ?? item.url}
                </div>
                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px', marginTop: '2px' })}>
                  {item.sourceId != null && handle.props.sourceName[item.sourceId]
                    ? `${handle.props.sourceName[item.sourceId]} · `
                    : ''}
                  {hostOf(item.url)} · found {ageAgo(item.discoveredAt)}
                  {item.attempts > 0 ? ` · ${item.attempts} attempts` : ''}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p mix={css({ color: 'var(--muted)' })}>Queue is clear — the next poll will refill it.</p>
        )}
        {handle.props.failed.length > 0 ? (
          <>
            <h2 mix={css({ fontSize: '18px', margin: '22px 0 10px' })}>Failed ({s.failed})</h2>
            <ul mix={listStyle}>
              {handle.props.failed.map((item) => (
                <li key={item.id} mix={cardStyle}>
                  <div mix={css({ fontWeight: 600 })}>
                    {item.title ?? item.url}
                  </div>
                  <div mix={css({ color: '#ff8a8a', fontSize: '12.5px', marginTop: '2px' })}>
                    {item.error ?? 'unknown error'} · {item.attempts} attempts
                  </div>
                  <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>
                    {hostOf(item.url)} · found {ageAgo(item.discoveredAt)}
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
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

const listStyle = css({ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' })
const cardStyle = css({ border: '1px solid var(--line)', background: 'var(--panel)', borderRadius: '12px', padding: '10px 14px' })
const primaryBtnStyle = css({
  background: 'var(--accent)',
  color: '#06281a',
  fontWeight: 700,
  border: 0,
  borderRadius: '10px',
  padding: '9px 16px',
  cursor: 'pointer',
  fontSize: '14px',
})
const ghostBtnStyle = css({
  background: 'transparent',
  border: '1px solid var(--line)',
  color: 'var(--ink)',
  borderRadius: '10px',
  padding: '9px 16px',
  cursor: 'pointer',
  fontSize: '14px',
})
