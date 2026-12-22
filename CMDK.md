# cmd+k — exploration spec for parsed/collated data

DNA from Linear (<50ms, grouped, Backspace pops scope), Raycast (Enter=open, Tab=actions, right preview), Notion/NotebookLM (AI answers must cite), Obsidian (separate go-to vs command, `[[` native), Spotlight (`from: tag: before:` syntax + Quick Look), Superhuman (every result one-key action), DeepWiki (symbol/file/concept facets + diagram preview).

## Layout

`cmd/ctrl+K` global, `/` in-note, `cmd+J` AI-ask prefilled. Modal 720px → 1020px with preview (`→`/`Tab`). Zones: input+scope chips | grouped results (left) | preview+actions (right). `Esc` pops/closes.

Modes: `> ` command, `# ` tag/concept, `@ ` creator/source, `? ` AI ask, `! ` save/clip, no prefix universal.
E.g. `fed rates #economy from:FT after:2026-08-01`, `? what did I save on SMRs?`, `@Colby Smith recent`.

## Groups (ranked)

1. AI Answer (if `?` or long query): 2-3 sentences + `[1][2]` citations, `⌘↵` open as note, `Tab` copy MD with refs. Streams under input, never covers top hits.
2. Best/Frecency (pins, recent opens, current MOC boost).
3. Articles (headline + source • time • 1-line summary + topic chips + read dot).
4. Claims/Quotes (text + stance badge + source link).
5. Concepts/Topics/People (prefLabel + alts + count).
6. Commands (Open MOC, Mark read, Summarize→atomic, Mute source/topic, Export MD…) with shortcuts.

Filters: `tag: about: from: by: type:article|claim|image|concept time:24h|7d|before:|after: status:unread|saved has:image|quote sort:relevance|recent|frecency`.

## Preview

- Article: cover, summary, top 3 claims, entities/topics, provenance (fetched, hash). Keys: `↵` Open, `S` Save, `A` Atomicize, `C` Copy cite.
- Claim: quote in context + support/refute links.
- Concept: def, broader/narrower, top articles, interest sparkline.

Keys: `↑↓/ctrl-n/p` move, `↵` open top, `⌘↵` AI ask, `→/Tab` preview+actions, `←/⌫` empty pops scope, `S/M/C/A/1-6/Esc`.

Ranking: `0.45*semantic + 0.25*frecency + 0.15*recency + 0.10*source_trust + 0.05*exact`. Show `Why?` on hover.

Empty state is creator: `Create Concept [name]`, `Add feed`, `Import URL`.

## Stack

`cmdk` or `kbar` + `uFuzzy/Fuse/command-score`, virtualize >2-3k, local SQLite FTS5 + sqlite-vec (<100ms first paint, <400ms re-rank), command registry keyed by stable AIX `id` + `keywords[]`, pages stack for nested flows, `input[role=combobox]+listbox`, focus trap. Empty-result → create actions, never dead-end.
