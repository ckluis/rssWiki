# Storage — OKF v0.2 + AIX v0.2 dual (single store)

Verified 2026-09-07:
- AIX repo live: https://github.com/DavidROliverBA/aix-format — "strict superset of Google Cloud's OKF v0.2. Every AIX bundle is also a valid OKF bundle."
- OKF canonical now: https://github.com/GoogleCloudPlatform/open-knowledge-format (copy under `knowledge-catalog/tree/main/okf` frozen).
- AIX adds exactly 4 things: stable `id`, typed `links[]`, `media[]` with hash identity, federation (`manifest.aix.yaml`, `namespace`). Adopts OKF trust fields unchanged.

## Rule: store once as AIX L2, get OKF free

```
bundle/
  manifest.aix.yaml
  index.md          # no frontmatter, progressive disclosure
  log.md            # ## YYYY-MM-DD entries, newest first
  articles/<YYYY-MM-DD>-<slug>.md
  assets/<sha256-prefix>.<ext>
  embeddings/<concept-id>.vec.json   # optional sidecars
```

- Filename `<date>-<slug>.md` for humans; `id: <slug>` kebab, no `/`, never changes; on rename push old into `aliases[]`.
- Every `links[].to` uses `id` (or `ns/id` cross-bundle) AND is mirrored by a plain body link `[label](./<file>.md)` — compat rule §6.4.
- Frontmatter per article: `type: Article` (required), `id, title, description, resource, tags[], aliases[], generated{by,at}, verified[{by,at}], status draft|stable|deprecated, stale_after, sources[{resource!,id?,title?,author?,last_modified?}], provenance{confidence high|medium|low, source primary|secondary|synthesis|external}, links[{rel!,to!,note?}], media[{uri!,hash?,title?,describes?,embedding?}]`.
- Rel vocab: `relates-to, part-of/has-part, depends-on, references, derived-from, supersedes/superseded-by, contradicts, authored-by, describes` + `depicts, discusses`.
- RSS pipeline writes: `generated.by: pipeline:rss-ingest/<ver>`, `sources[]` = feed URL + article URL, `provenance.source: external, confidence: low` until verified (add `human:` entry to promote tier), `stale_after: +180d`.
- Images content-addressed under `assets/`, `media.hash: sha256:…` is dedupe key; `embedding` = URI pointer only.
- Validate in CI: `python3 tools/aix-validate.py bundle/ --level 2` (→ `--level 3` when federating).

## Example (AIX L2 = valid OKF)

```markdown
---
type: Article
id: fed-holds-rates-2026-09-03
title: Fed holds rates, signals cuts
resource: https://ex.com/fed-2026-09-03
tags: [economy, central-banking]
generated: {by: pipeline:rss-ingest/1.0, at: 2026-09-07T08:00:00Z}
verified: [{by: process:rss-dedup, at: 2026-09-07T08:01:00Z}]
status: stable
stale_after: 2027-03-07T00:00:00Z
sources:
  - id: ft-feed
    resource: https://ex.com/fed-2026-09-03
    title: Fed holds rates
provenance: {confidence: medium, source: secondary}
links:
  - {rel: describes, to: federal-reserve}
  - {rel: about, to: topic-central-banking}
media:
  - uri: ./assets/9f2c8a41.png
    hash: sha256:9f2c8a41d6c4e9b0a1f
---
# Fed holds rates, signals cuts
Body… ![chart](./assets/9f2c8a41.png)
See [Federal Reserve](./federal-reserve.md).
```

Frictionless Data Package (OKFN `datapackage.json`+CSV) was considered and rejected: no articles/md body, links-as-graph, trust tiers, or LLM consumption — wrong fit.
