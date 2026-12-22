import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import { Shell } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import type { SourceStats } from '../../data/ingest.ts'

// Sources is a public directory (name · connection · coverage) with two
// doors: anyone may SUGGEST a URL (evaluated before it can stick), while
// the edit UI renders for the owner only — mutations require the owner
// token (see app/middleware/owner.ts).
import type { SuggestionRow } from './controller.tsx'
import { domain } from '../../domain/index.ts'

export function SourcesPage(handle: Handle<{ sources: SourceStats[]; suggestions: SuggestionRow[]; owner: boolean; notice: string | null; pending: number; head: HeadMeta }>) {
  return () => (
    <Shell title={`Sources — ${domain.site.title}`} head={handle.props.head}>
      <h1 mix={css({ fontSize: '26px', margin: '4px 0 4px' })}>Sources</h1>
      <p mix={css({ color: 'var(--muted)', marginTop: 0 })}>
        {handle.props.sources.length} subscriptions — name, connection type, coverage. To propose one, suggest a URL below; every suggestion is
        evaluated for feed health before it can become permanent.{' '}
        <a href={routes.queue.index.href()} mix={css({ color: 'var(--accent)' })}>
          Ingest queue ({handle.props.pending} pending) →
        </a>
      </p>
      {handle.props.notice ? (
        <p role="status" mix={css({ border: '1px solid var(--accent)', borderRadius: '10px', padding: '10px 14px', fontSize: '14px' })}>
          {handle.props.notice}
        </p>
      ) : null}
      <h2 mix={css({ fontSize: '18px', margin: '20px 0 10px' })}>Subscribed ({handle.props.sources.length})</h2>
      <ul mix={css({ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' })}>
        {handle.props.sources.map((src) => (
          <li
            key={src.id}
            mix={css({
              border: '1px solid var(--line)',
              borderRadius: '12px',
              padding: '10px 14px',
              background: 'var(--panel)',
            })}
          >
            <div mix={css({ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' })}>
              <div mix={css({ flex: '1 1 240px', minWidth: 0 })}>
                <strong>{src.name}</strong>{' '}
                <span mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
                  · {src.ingest_mode} · {src.articleCount} articles
                </span>
                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis' })}>
                  {src.homepage}
                </div>
              </div>
              {handle.props.owner ? (
                src.feed_url ? (
                  <form method="post" action={routes.sources.fetch.href({ id: String(src.id) })}>
                    <button type="submit" mix={ghostBtnStyle}>
                      Fetch now
                    </button>
                  </form>
                ) : (
                  <span mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>browser pass pending</span>
                )
              ) : src.feed_url ? (
                <span mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>feed</span>
              ) : (
                <span mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>site</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <h2 mix={css({ fontSize: '18px', margin: '24px 0 10px' })}>Suggest a source</h2>
      <p mix={css({ color: 'var(--muted)', fontSize: '13.5px', marginTop: 0 })}>
        Paste any feed or site URL. It lands in the review queue — an evaluation pass checks feed health and duplication before it can become a
        subscription. Nothing is fetched from your submission alone.
      </p>
      <form method="post" action={routes.sources.suggest.href()} mix={css({ display: 'grid', gap: '8px', maxWidth: '520px' })}>
        <label mix={labelStyle}>
          Feed or site URL
          <input name="url" type="url" required placeholder="https://…" mix={inputStyle} />
        </label>
        <label mix={labelStyle}>
          Name <span mix={css({ color: 'var(--muted)' })}>(optional)</span>
          <input name="name" maxLength={120} placeholder="Who publishes this?" mix={inputStyle} />
        </label>
        <button type="submit" mix={[ghostBtnStyle, css({ justifySelf: 'start' })]}>
          Suggest for review
        </button>
      </form>
      {handle.props.owner && handle.props.suggestions.length > 0 ? (
        <>
          <h2 mix={css({ fontSize: '18px', margin: '24px 0 10px' })}>Review queue (owner)</h2>
          <ul mix={css({ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' })}>
            {handle.props.suggestions.map((sg) => (
              <li
                key={sg.id}
                mix={css({ border: '1px solid var(--line)', borderRadius: '12px', padding: '10px 14px', background: 'var(--panel)', fontSize: '13.5px' })}
              >
                <div mix={css({ display: 'flex', gap: '10px', alignItems: 'baseline', flexWrap: 'wrap' })}>
                  <strong mix={css({ overflow: 'hidden', textOverflow: 'ellipsis' })}>{sg.name || sg.url}</strong>
                  <span
                    mix={css({
                      fontSize: '11px',
                      fontWeight: 800,
                      borderRadius: '5px',
                      padding: '0 6px',
                      border: '1px solid var(--line)',
                      color: sg.status === 'approved' ? 'var(--accent)' : sg.status === 'rejected' ? 'var(--red)' : 'var(--gold)',
                    })}
                  >
                    {sg.status}
                  </span>
                </div>
                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis' })}>{sg.url}</div>
                {sg.reason ? <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>{sg.reason}</div> : null}
                {sg.status === 'pending' ? (
                  <div mix={css({ display: 'flex', gap: '8px', marginTop: '8px' })}>
                    <form method="post" action={routes.sources.approveSuggestion.href({ id: String(sg.id) })}>
                      <button type="submit" mix={ghostBtnStyle}>
                        Evaluate & approve
                      </button>
                    </form>
                    <form method="post" action={routes.sources.rejectSuggestion.href({ id: String(sg.id) })}>
                      <button type="submit" mix={ghostBtnStyle}>
                        Reject
                      </button>
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Shell>
  )
}

const labelStyle = css({ display: 'grid', gap: '6px', fontSize: '13px', color: 'var(--muted)' })
const inputStyle = css({
  font: 'inherit',
  color: 'var(--ink)',
  background: 'var(--bg)',
  border: '1px solid var(--line)',
  borderRadius: '10px',
  padding: '8px 12px',
})
const ghostBtnStyle = css({
  background: 'transparent',
  border: '1px solid var(--line)',
  color: 'var(--ink)',
  borderRadius: '8px',
  padding: '6px 12px',
  cursor: 'pointer',
  fontSize: '13px',
})
