// Theme 7 — compound `?with=` filter URL helpers for topic pages.
//
// Repeated `?with=` params mean AND. All builders preserve the unrelated
// params (q/sort) and emit one `with` key per active filter.

export interface TopicQueryState {
  q: string
  withFilters: string[]
  sort: string
  range?: number
}

function cleanWith(withFilters: string[]): string[] {
  return withFilters.map((w) => w.trim()).filter((w) => w.length > 0)
}

export function buildTopicUrl(self: string, state: TopicQueryState): string {
  let params = new URLSearchParams()
  if (state.q) params.set('q', state.q)
  for (let w of cleanWith(state.withFilters)) params.append('with', w)
  if (state.sort && state.sort !== 'relevance') params.set('sort', state.sort)
  if (state.range === 3 || state.range === 6) params.set('range', String(state.range))
  let s = params.toString()
  return s ? `${self}?${s}` : self
}

// Toggle a co-topic chip: present → removed, absent → added.
export function toggleWith(current: string[], label: string): string[] {
  let list = cleanWith(current)
  return list.includes(label) ? list.filter((w) => w !== label) : [...list, label]
}

export function removeWith(current: string[], label: string): string[] {
  return cleanWith(current).filter((w) => w !== label)
}
