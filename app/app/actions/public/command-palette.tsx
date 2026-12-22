import { clientEntry, css, on, type Handle, type SerializableProps } from 'remix/ui'

import { routes } from '../../routes.ts'

interface PaletteProps extends SerializableProps {}

interface ArticleHit {
  id: string
  headline: string
  summary: string | null
  tags: Array<{ label: string; relevance: number }>
  score: number
  sourceName: string | null
  domain: string | null
  publishedAt: number | null
}

interface TopicHit {
  label: string
  kind: string
  count: number
  score: number
}

function looksLikeUrl(s: string): boolean {
  return /^https?:\/\/\S+\.\S+/i.test(s.trim())
}

interface ActionRow {
  id: string
  headline: string
  detail: string
  url: string | null
}

interface DiscoveredFeed {
  url: string
  title: string | null
  count: number
}

interface Discovery {
  url: string
  origin: string
  title: string | null
  feeds: DiscoveredFeed[]
  siteCount: number | null
}

type IngestState = 'loading' | 'ready' | 'working' | 'done' | 'error'

interface IngestResult {
  kind: 'page' | 'subscribe' | 'site'
  headline: string
  detail: string
  href: string | null
}

// ⌘K palette: TOPICS left, ARTICLES right — the ontology leads.
// `#query` scopes to topics only. Clicking any result closes the palette
// first so it never lingers over the next page.
export const CommandPalette = clientEntry(
  import.meta.url,
  function CommandPalette(handle: Handle<PaletteProps>) {
    let open = false
    let query = ''
    let articles: ArticleHit[] = []
    let topics: TopicHit[] = []
    let activeCol: 'topics' | 'articles' = 'articles'
    let activeIdx = 0
    let pending = 0
    // ~180ms debounce + abort: typing never fires a request per keystroke
    // and stale flights never overwrite fresh results.
    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    let inflight: AbortController | null = null
    const DEBOUNCE_MS = 180
    // Ingest modal: paste a link, hit enter, pick page / feeds / site.
    // Discovery runs server-side; the modal opens instantly on 'loading'.
    let ingestOpen = false
    let ingestUrl = ''
    let ingestState: IngestState = 'loading'
    let discovery: Discovery | null = null
    let ingestMsg = ''
    let ingestResult: IngestResult | null = null
    let busyFeed: string | null = null
    let discoverFlight: AbortController | null = null

    function topicsOnly(): boolean {
      return query.trim().startsWith('#')
    }

    function visibleTopics(): TopicHit[] {
      return topics.slice(0, 8)
    }

    function visibleArticles(): ArticleHit[] {
      return topicsOnly() ? [] : articles.slice(0, 8)
    }

    function target(col: 'topics' | 'articles', idx: number): string | null {
      // actions open the ingest modal (handled in the Enter branch) —
      // they never navigate directly.
      let acts = actionRows()
      if (col === 'topics' && idx < acts.length) return null
      let tIdx = col === 'topics' ? idx - acts.length : idx
      if (col === 'topics') {
        let t = visibleTopics()[tIdx]
        return t ? `/topics/${encodeURIComponent(t.label)}` : null
      }
      let a = visibleArticles()[idx]
      return a ? `/wiki/${a.id}` : null
    }

    function go(col: 'topics' | 'articles', idx: number) {
      let href = target(col, idx)
      if (!href) return
      open = false
      handle.update()
      window.location.href = href
    }

    function search(next: string) {
      query = next
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = null
      if (!next.trim()) {
        void runSearch(next)
        return
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        void runSearch(next)
      }, DEBOUNCE_MS)
    }

    async function runSearch(next: string) {
      query = next
      let ticket = ++pending
      let raw = next.trim()
      let only = raw.startsWith('#')
      let q = only ? raw.slice(1) : raw
      // from:source outlet filter (kept visible in the input)
      let fromMatch = q.match(/(?:^|\s)from:("[^"]+"|\S+)/i)
      let from = fromMatch ? fromMatch[1].replace(/^"|"$/g, '') : ''
      if (fromMatch && fromMatch.index !== undefined) q = (q.slice(0, fromMatch.index) + ' ' + q.slice(fromMatch.index + fromMatch[0].length)).trim()
      if (!only && activeCol === 'topics' && topics.length === 0 && actionRows().length === 0) {
        activeCol = 'articles'
        activeIdx = 0
      }
      let url = `${routes.api.search.href()}?q=${encodeURIComponent(q)}${only ? '&scope=topics' : ''}${from ? `&from=${encodeURIComponent(from)}` : ''}`
      inflight?.abort()
      let controller = new AbortController()
      inflight = controller
      let res: Response
      try {
        res = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal })
      } catch {
        // Aborted (superseded keystroke) or unreachable — never clobber state.
        return
      } finally {
        if (inflight === controller) inflight = null
      }
      if (handle.signal.aborted || controller.signal.aborted || ticket !== pending) return
      let json = (await res.json()) as { articles: ArticleHit[]; topics: TopicHit[] }
      articles = json.articles
      topics = json.topics
      if (!only && looksLikeUrl(raw)) {
        // Pasted link: focus the "＋ Add" action row so Enter opens the
        // ingest modal — the whole point of pasting a link.
        activeCol = 'topics'
        activeIdx = 0
      } else {
        activeCol = only ? 'topics' : 'articles'
        activeIdx = 0
      }
      await handle.update()
    }

    function openPalette() {
      open = true
      handle.update()
      handle.queueTask(() => document.getElementById('rsswiki-cmdk-input')?.focus())
      search('')
    }

    // Add-source action rows: bare URL, or `> …`. Enter opens the
    // ingest modal in place — Sources is manage-only now.
    function actionRows(): ActionRow[] {
      let raw = query.trim()
      if (looksLikeUrl(raw)) {
        return [
          {
            id: `add:${raw}`,
            headline: `＋ Add ${raw.length > 52 ? `${raw.slice(0, 52)}…` : raw}`,
            detail: 'just this page · specific feeds · whole site',
            url: raw,
          },
        ]
      }
      if (raw.startsWith('>')) {
        let rest = raw.slice(1).trim()
        return [
          {
            id: 'add:source',
            headline: rest ? `＋ Add ${rest}` : '＋ Add a new source…',
            detail: looksLikeUrl(rest) ? 'just this page · specific feeds · whole site' : 'paste a link to add it',
            url: looksLikeUrl(rest) ? rest : null,
          },
        ]
      }
      return []
    }

    async function openIngest(raw: string) {
      ingestOpen = true
      ingestUrl = raw.trim()
      ingestState = 'loading'
      discovery = null
      ingestMsg = ''
      ingestResult = null
      busyFeed = null
      await handle.update()
      discoverFlight?.abort()
      let controller = new AbortController()
      discoverFlight = controller
      try {
        let res = await fetch(`${routes.api.discover.href()}?url=${encodeURIComponent(ingestUrl)}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        })
        let json = (await res.json()) as { ok: boolean; error?: string } & Partial<Discovery>
        if (handle.signal.aborted || controller.signal.aborted) return
        if (!json.ok || !json.url) {
          ingestState = 'error'
          ingestMsg = json.error ?? 'Could not reach that page.'
        } else {
          ingestState = 'ready'
          discovery = {
            url: json.url,
            origin: json.origin ?? '',
            title: json.title ?? null,
            feeds: json.feeds ?? [],
            siteCount: json.siteCount ?? null,
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          ingestState = 'error'
          ingestMsg = 'Could not reach that page.'
        }
      } finally {
        if (discoverFlight === controller) discoverFlight = null
      }
      await handle.update()
    }

    function closeIngest() {
      ingestOpen = false
      discoverFlight?.abort()
      discoverFlight = null
      handle.update()
    }

    async function ingestPost(
      kind: 'page' | 'subscribe' | 'site',
      fields: Record<string, string>,
      done: (json: Record<string, unknown>) => IngestResult | null,
    ) {
      ingestState = 'working'
      ingestMsg = ''
      await handle.update()
      let href =
        kind === 'page'
          ? routes.api.ingestPage.href()
          : kind === 'subscribe'
            ? routes.api.ingestSubscribe.href()
            : routes.api.ingestSite.href()
      let fd = new FormData()
      for (let [k, v] of Object.entries(fields)) fd.set(k, v)
      try {
        let res = await fetch(href, { method: 'POST', body: fd, headers: { Accept: 'application/json' } })
        let json = (await res.json()) as Record<string, unknown> & { ok: boolean; error?: string }
        if (!json.ok) {
          ingestState = 'error'
          ingestMsg = json.error ?? 'Something failed.'
        } else {
          let result = done(json)
          if (result) {
            ingestState = 'done'
            ingestResult = result
          } else {
            ingestState = 'ready'
          }
        }
      } catch {
        ingestState = 'error'
        ingestMsg = 'Request failed — try again.'
      }
      busyFeed = null
      await handle.update()
    }

    function ingestThisPage() {
      void ingestPost('page', { url: ingestUrl }, (json) => ({
        kind: 'page',
        headline: json.deduped ? 'Already in your wiki' : 'Page added to the wiki',
        detail: 'Bodies, claims, entities and links derived automatically.',
        href: typeof json.id === 'string' ? `/wiki/${json.id}` : null,
      }))
    }

    function subscribeFeed(feed: DiscoveredFeed) {
      busyFeed = feed.url
      void ingestPost(
        'subscribe',
        { feedUrl: feed.url, homepage: discovery?.origin ?? '' },
        (json) => ({
          kind: 'subscribe',
          headline: `Subscribed — +${String(json.added ?? 0)} articles`,
          detail: `First fetch ingested; future items arrive via the queue. (${String(json.total ?? '?')} in feed)`,
          href: routes.sources.index.href(),
        }),
      )
    }

    function ingestWholeSite() {
      void ingestPost(
        'site',
        { url: discovery?.origin ?? ingestUrl, name: discovery?.title ?? '' },
        (json) => ({
          kind: 'site',
          headline: `Site queued — +${String(json.enqueued ?? 0)} pages`,
          detail: 'Background drain fetches bodies and derives the wiki. Track it in Sources.',
          href: routes.sources.index.href(),
        }),
      )
    }

    function openResult(href: string) {
      closePalette()
      window.location.href = href
    }

    function renderIngestModal() {
      let busy = ingestState === 'working'
      let d = discovery
      return (
        <div role="dialog" aria-modal="true" aria-label="Add source" mix={ingestModalStyle}>
          <button type="button" mix={[ghostBtnStyle, on('click', () => closeIngest())]}>
            ← back to search
          </button>
          <h2 mix={css({ fontSize: '22px', margin: '12px 0 2px', letterSpacing: '-0.01em' })}>
            {d?.title ?? 'Add to your wiki'}
          </h2>
          <p mix={css({ color: 'var(--muted)', fontSize: '13px', margin: '0 0 16px', overflowWrap: 'break-word' })}>
            {ingestUrl}
          </p>
          {ingestState === 'loading' ? (
            <div mix={css({ display: 'grid', gap: '10px' })}>
              <div mix={ingestSkeletonStyle}>Checking the page for feeds…</div>
              <div mix={[ingestSkeletonStyle, css({ width: '70%' })]}> </div>
              <div mix={[ingestSkeletonStyle, css({ width: '45%' })]}> </div>
            </div>
          ) : null}
          {ingestState === 'error' ? (
            <div mix={css({ display: 'grid', gap: '12px', justifyItems: 'start' })}>
              <p role="alert" mix={css({ color: '#ff8a8a', margin: 0 })}>{ingestMsg || 'Something failed.'}</p>
              <button type="button" mix={[primaryBtnStyle, on('click', () => void openIngest(ingestUrl))]}>
                Try again
              </button>
            </div>
          ) : null}
          {ingestResult && ingestState === 'done' ? (
            <div mix={ingestDoneStyle} role="status">
              <div mix={css({ fontWeight: 800, fontSize: '16px' })}>✓ {ingestResult.headline}</div>
              <div mix={css({ color: 'var(--muted)', fontSize: '13.5px', marginTop: '4px' })}>{ingestResult.detail}</div>
              {ingestResult.href ? (
                <button
                  type="button"
                  mix={[primaryBtnStyle, css({ marginTop: '12px' }), on('click', () => openResult((ingestResult as IngestResult).href as string))]}
                >
                  Open it →
                </button>
              ) : null}
            </div>
          ) : null}
          {ingestState === 'ready' || ingestState === 'working' || ingestState === 'done' ? (
            <div mix={ingestCardsStyle}>
              <div mix={ingestCardStyle}>
                <div mix={css({ fontSize: '26px' })}>📄</div>
                <div mix={css({ fontWeight: 800, fontSize: '16px', margin: '6px 0 2px' })}>Just this page</div>
                <p mix={css({ color: 'var(--muted)', fontSize: '13px', margin: '0 0 12px' })}>
                  One article, fully compiled — body, claims, entities, links.
                </p>
                <button type="button" mix={[primaryBtnStyle, on('click', () => ingestThisPage())]} disabled={busy}>
                  {busy ? 'Working…' : 'Add this page'}
                </button>
              </div>
              <div mix={ingestCardStyle}>
                <div mix={css({ fontSize: '26px' })}>📡</div>
                <div mix={css({ fontWeight: 800, fontSize: '16px', margin: '6px 0 2px' })}>Specific feeds</div>
                {d && d.feeds.length > 0 ? (
                  <ul mix={css({ listStyle: 'none', margin: '0 0 4px', padding: 0, display: 'grid', gap: '8px' })}>
                    {d.feeds.map((f) => (
                      <li key={f.url} mix={css({ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between' })}>
                        <span mix={css({ fontSize: '13px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
                          {f.title ?? f.url} <span mix={css({ color: 'var(--muted)' })}>· {f.count}</span>
                        </span>
                        <button
                          type="button"
                          mix={[ghostBtnStyle, on('click', () => subscribeFeed(f))]}
                          disabled={busy}
                        >
                          {busyFeed === f.url ? '…' : 'Subscribe'}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p mix={css({ color: 'var(--muted)', fontSize: '13px', margin: '0 0 12px' })}>
                    No feeds found on this page.
                  </p>
                )}
              </div>
              <div mix={ingestCardStyle}>
                <div mix={css({ fontSize: '26px' })}>🌐</div>
                <div mix={css({ fontWeight: 800, fontSize: '16px', margin: '6px 0 2px' })}>Whole site</div>
                <p mix={css({ color: 'var(--muted)', fontSize: '13px', margin: '0 0 12px' })}>
                  {d?.siteCount ? `≈${d.siteCount} pages via sitemap — queued for background ingest.` : 'Site size unknown — we will queue what the sitemap exposes.'}
                </p>
                <button type="button" mix={[primaryBtnStyle, on('click', () => ingestWholeSite())]} disabled={busy}>
                  {busy ? 'Working…' : 'Add whole site'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )
    }

    function closePalette() {
      if (!open) return
      open = false
      ingestOpen = false
      discoverFlight?.abort()
      discoverFlight = null
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = null
      inflight?.abort()
      inflight = null
      handle.update()
    }

    handle.queueTask(() => {
      window.addEventListener(
        'keydown',
        (event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault()
            openPalette()
          } else if (event.key === 'Escape' && open) {
            if (ingestOpen) closeIngest()
            else closePalette()
          }
        },
        { signal: handle.signal },
      )
    })

    return () => {
      let only = topicsOnly()
      let tList = visibleTopics()
      let aList = visibleArticles()
      let acts = actionRows()
      let topicCount = acts.length + tList.length
      let activeId =
        activeCol === 'topics'
          ? activeIdx < acts.length
            ? `rsswiki-hit-x-${activeIdx}`
            : tList[activeIdx - acts.length] ? `rsswiki-hit-t-${activeIdx - acts.length}` : undefined
          : aList[activeIdx] ? `rsswiki-hit-a-${activeIdx}` : undefined
      return (
        <div>
          <button type="button" mix={[triggerStyle, on('click', () => openPalette())]}>
            Search topics & articles… <span mix={css({ color: 'var(--muted)' })}>⌘K</span>
          </button>
          {open ? (
            <div
              role="presentation"
              mix={[
                overlayStyle,
                on('click', (event) => {
                  if (event.target === event.currentTarget) closePalette()
                }),
              ]}
            >
              <div role="dialog" aria-modal="true" aria-label="Search wiki" mix={[dialogStyle, only ? null : wideDialogStyle]}>
                {ingestOpen ? (
                  renderIngestModal()
                ) : (
                <>
                <input
                  id="rsswiki-cmdk-input"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="rsswiki-cmdk-list"
                  aria-activedescendant={activeId}
                  placeholder="Search topics & articles…  (# topics · from:source)"
                  value={query}
                  autocomplete="off"
                  mix={[
                    inputStyle,
                    on('input', (event) => search((event.target as HTMLInputElement).value)),
                    on('keydown', (event) => {
                      let cols: Array<'topics' | 'articles'> = only ? ['topics'] : ['topics', 'articles']
                      let colIdx = cols.indexOf(activeCol)
                      let colLen = activeCol === 'topics' ? topicCount : aList.length
                      if (event.key === 'ArrowDown') {
                        event.preventDefault()
                        activeIdx = Math.min(activeIdx + 1, Math.max(colLen - 1, 0))
                        handle.update()
                      } else if (event.key === 'ArrowUp') {
                        event.preventDefault()
                        activeIdx = Math.max(activeIdx - 1, 0)
                        handle.update()
                      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Tab') {
                        event.preventDefault()
                        let next = cols[(colIdx + 1) % cols.length]
                        activeCol = next
                        activeIdx = 0
                        handle.update()
                      } else if (event.key === 'Enter') {
                        if (ingestOpen) return
                        if (activeCol === 'topics' && activeIdx < acts.length) {
                          event.preventDefault()
                          let u = acts[activeIdx].url
                          if (u) void openIngest(u)
                          return
                        }
                        go(activeCol, activeIdx)
                      }
                    }),
                  ]}
                />
                <div id="rsswiki-cmdk-list" mix={only ? singleColStyle : splitStyle}>
                  <section aria-label="Topics">
                    <div mix={groupHeaderStyle}>Topics</div>
                    <ul role="listbox" aria-label="Topics" mix={listStyle}>
                      {acts.map((a, i) => (
                        <li
                          key={a.id}
                          id={`rsswiki-hit-x-${i}`}
                          role="option"
                          aria-selected={activeCol === 'topics' && i === activeIdx ? 'true' : 'false'}
                          mix={[itemStyle, activeCol === 'topics' && i === activeIdx ? activeItemStyle : null, actionItemStyle]}
                        >
                          {a.url ? (
                            <button
                              type="button"
                              mix={[rowButtonStyle, on('click', () => void openIngest(a.url as string))]}
                            >
                              <span aria-hidden="true" mix={iconActionStyle}>
                                <PlusIcon />
                              </span>
                              <span>
                                <div mix={css({ fontWeight: 700 })}>{a.headline}</div>
                                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>{a.detail}</div>
                              </span>
                            </button>
                          ) : (
                            <span mix={rowLinkStyle}>
                              <span aria-hidden="true" mix={iconActionStyle}>
                                <PlusIcon />
                              </span>
                              <span>
                                <div mix={css({ fontWeight: 700 })}>{a.headline}</div>
                                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>{a.detail}</div>
                              </span>
                            </span>
                          )}
                        </li>
                      ))}
                      {tList.map((t, i) => (
                        <li
                          key={t.label}
                          id={`rsswiki-hit-t-${i}`}
                          role="option"
                          aria-selected={activeCol === 'topics' && i + acts.length === activeIdx ? 'true' : 'false'}
                          mix={[itemStyle, activeCol === 'topics' && i + acts.length === activeIdx ? activeItemStyle : null]}
                        >
                          <a
                            href={`/topics/${encodeURIComponent(t.label)}`}
                            mix={[rowLinkStyle, on('click', () => closePalette())]}
                          >
                            <span aria-hidden="true" mix={iconTopicStyle}>
                              <TagIcon />
                            </span>
                            <span>
                              <div mix={css({ fontWeight: 600 })}># {t.label}</div>
                              <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>
                                {t.kind} · ×{t.count} articles
                              </div>
                            </span>
                          </a>
                        </li>
                      ))}
                      {tList.length === 0 ? <li mix={emptyStyle}>No topics match.</li> : null}
                    </ul>
                  </section>
                  {only ? null : (
                    <section aria-label="Articles">
                      <div mix={groupHeaderStyle}>Articles</div>
                      <ul role="listbox" aria-label="Articles" mix={listStyle}>
                        {aList.map((h, i) => (
                          <li
                            key={h.id}
                            id={`rsswiki-hit-a-${i}`}
                            role="option"
                            aria-selected={activeCol === 'articles' && i === activeIdx ? 'true' : 'false'}
                            mix={[itemStyle, activeCol === 'articles' && i === activeIdx ? activeItemStyle : null]}
                          >
                            <a href={`/wiki/${h.id}`} mix={[rowLinkStyle, on('click', () => closePalette())]}>
                              <span aria-hidden="true" mix={iconArticleStyle}>
                                <DocIcon />
                              </span>
                              <span>
                                <div mix={css({ fontWeight: 600 })}>{h.headline}</div>
                                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>
                                  {h.sourceName ?? h.domain ?? 'unknown source'}
                                  {h.publishedAt ? ` · ${new Date(h.publishedAt).toISOString().slice(0, 10)}` : ''}
                                </div>
                                <div mix={css({ color: 'var(--muted)', fontSize: '12.5px' })}>
                                  {h.tags.map((t) => `${t.label} ${t.relevance.toFixed(2)}`).join(' · ')}
                                  {h.tags.length > 0 ? ' · ' : ''}score {h.score.toFixed(2)}
                                </div>
                              </span>
                            </a>
                          </li>
                        ))}
                        {aList.length === 0 ? <li mix={emptyStyle}>No articles match.</li> : null}
                      </ul>
                    </section>
                  )}
                </div>
                <div mix={css({ borderTop: '1px solid var(--line)', padding: '8px 14px', fontSize: '12px', color: 'var(--muted)' })}>
                  ↑↓ move · ←→/tab switch column · ↵ open · # topics · from:source · paste a link + ↵ to add · esc close
                </div>
                </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )
    }
  },
)

function DocIcon() {
  return () => (
    <svg viewBox="0 0 16 16" fill="none" width="16" height="16">
      <path d="M4 1.5h5.5L12.5 4.5V14.5H4V1.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <path d="M9.5 1.5V4.5H12.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
    </svg>
  )
}

function TagIcon() {
  return () => (
    <svg viewBox="0 0 16 16" fill="none" width="16" height="16">
      <path d="M2.5 2.5H8L13.5 8L8 13.5L2.5 8V2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <circle cx="5.5" cy="5.5" r="1.2" fill="currentColor" />
    </svg>
  )
}

function PlusIcon() {
  return () => (
    <svg viewBox="0 0 16 16" fill="none" width="16" height="16">
      <path d="M8 2.5V13.5M2.5 8H13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  )
}

const triggerStyle = css({
  font: 'inherit',
  width: '100%',
  textAlign: 'left',
  background: 'var(--panel)',
  color: 'var(--muted)',
  border: '1px solid var(--line)',
  borderRadius: '10px',
  padding: '9px 12px',
  cursor: 'pointer',
  display: 'flex',
  justifyContent: 'space-between',
  marginTop: '18px',
})

const overlayStyle = css({
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.55)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'flex-start',
  paddingTop: '10vh',
  zIndex: 50,
})

const dialogStyle = css({
  width: 'min(680px, calc(100vw - 32px))',
  background: 'var(--panel)',
  border: '1px solid var(--line)',
  borderRadius: '14px',
  overflow: 'hidden',
  boxShadow: '0 24px 80px rgba(0,0,0,0.5)',
})

const wideDialogStyle = css({ width: 'min(980px, calc(100vw - 32px))' })

const splitStyle = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 3fr)',
  '@media (max-width: 720px)': { gridTemplateColumns: '1fr' },
})

const singleColStyle = css({ display: 'block' })

const inputStyle = css({
  font: 'inherit',
  width: '100%',
  background: 'transparent',
  color: 'var(--ink)',
  border: 0,
  outline: 'none',
  padding: '14px 16px',
  fontSize: '16px',
})

const listStyle = css({ listStyle: 'none', margin: 0, padding: '6px', maxHeight: '340px', overflow: 'auto' })

const groupHeaderStyle = css({
  fontSize: '11px',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  color: 'var(--muted)',
  padding: '10px 10px 4px',
  position: 'sticky',
  top: 0,
  background: 'var(--panel)',
})

const rowLinkStyle = css({ color: 'inherit', textDecoration: 'none', display: 'flex', gap: '10px' })

const rowButtonStyle = css({
  color: 'inherit',
  background: 'transparent',
  border: 0,
  padding: 0,
  font: 'inherit',
  textAlign: 'left',
  display: 'flex',
  gap: '10px',
  width: '100%',
  cursor: 'pointer',
})

const primaryBtnStyle = css({
  display: 'inline-block',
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
  borderRadius: '8px',
  padding: '6px 12px',
  cursor: 'pointer',
  fontSize: '13px',
  whiteSpace: 'nowrap',
})

const ingestModalStyle = css({
  padding: '20px 22px',
  maxHeight: 'min(78vh, 720px)',
  overflow: 'auto',
})

const ingestSkeletonStyle = css({
  border: '1px solid var(--line)',
  background: 'var(--chip)',
  borderRadius: '12px',
  padding: '14px 16px',
  color: 'var(--muted)',
  fontSize: '13.5px',
})

const ingestDoneStyle = css({
  border: '1px solid var(--accent)',
  borderRadius: '12px',
  padding: '14px 16px',
  marginBottom: '16px',
})

const ingestCardsStyle = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: '12px',
  '@media (max-width: 720px)': { gridTemplateColumns: '1fr' },
})

const ingestCardStyle = css({
  border: '1px solid var(--line)',
  background: 'var(--bg)',
  borderRadius: '14px',
  padding: '16px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
})

const itemStyle = css({ borderRadius: '10px', padding: '8px 10px' })
const activeItemStyle = css({ background: 'var(--chip)' })
const emptyStyle = css({ padding: '12px 14px', color: 'var(--muted)', fontSize: '13.5px' })
const actionItemStyle = css({ border: '1px dashed var(--line)' })
const iconArticleStyle = css({ flex: '0 0 20px', color: 'var(--accent)' })
const iconTopicStyle = css({ flex: '0 0 20px', color: '#7cb8e0' })
const iconActionStyle = css({ flex: '0 0 20px', color: 'var(--accent)' })
