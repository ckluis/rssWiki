import type { Handle } from 'remix/ui'
import { css } from 'remix/ui'

import { routes } from '../../routes.ts'
import { Shell } from '../../ui/shell.tsx'
import type { HeadMeta } from '../../ui/shell.tsx'
import { domain } from '../../domain/index.ts'

export function OwnerPage(handle: Handle<{ locked: boolean; notice: string | null; head: HeadMeta }>) {
  return () => (
    <Shell title={`Owner — ${domain.site.title}`} head={handle.props.head}>
      <h1 mix={css({ fontSize: '26px', margin: '4px 0 4px' })}>Owner</h1>
      {handle.props.notice ? (
        <p role="status" mix={css({ border: '1px solid var(--accent)', borderRadius: '10px', padding: '10px 14px', fontSize: '14px' })}>
          {handle.props.notice}
        </p>
      ) : null}
      {handle.props.locked ? (
        <>
          <p mix={css({ color: 'var(--muted)', fontSize: '14px' })}>
            This browser is not unlocked. Mutations (sources, queue, ingest) need the owner token from the server environment.
          </p>
          <form
            method="post"
            action={routes.owner.unlock.href()}
            mix={css({ display: 'grid', gap: '8px', marginTop: '10px', maxWidth: '420px' })}
          >
            <label mix={css({ display: 'grid', gap: '6px', fontSize: '13px', color: 'var(--muted)' })}>
              Owner token
              <input name="token" type="password" required autocomplete="off" mix={css({ font: 'inherit', color: 'var(--ink)', background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: '10px', padding: '8px 12px' })} />
            </label>
            <button
              type="submit"
              mix={css({ background: 'transparent', border: '1px solid var(--line)', color: 'var(--ink)', borderRadius: '8px', padding: '6px 12px', cursor: 'pointer', fontSize: '13px', justifySelf: 'start' })}
            >
              Unlock this browser
            </button>
          </form>
        </>
      ) : (
        <>
          <p mix={css({ color: 'var(--muted)', fontSize: '14px' })}>This browser is unlocked — edit controls are visible across the site.</p>
          <form method="post" action={routes.owner.lock.href()}>
            <button
              type="submit"
              mix={css({ background: 'transparent', border: '1px solid var(--line)', color: 'var(--ink)', borderRadius: '8px', padding: '6px 12px', cursor: 'pointer', fontSize: '13px' })}
            >
              Lock this browser
            </button>
          </form>
        </>
      )}
    </Shell>
  )
}
