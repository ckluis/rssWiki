# Ontology — minimal extensible (14 types, 12 relations)

Goal: every RSS/browser-parsed item is findable (cmd+k) → linked → trustworthy → actionable.

Pipeline: `fetch → normalize → dedup → extract → canonicalize → link → index`.

## Reuse, don't reinvent

- **Wikidata as ID layer, not ontology**: Mention → QID or NIL. Borrow QID+PID (`P31 instance-of`, `P279 subclass-of`), never force-link. NIL = new local entity.
- **schema.org Article family as ingest schema**: keep `headline, author{Person|Org+url}, publisher, datePublished/dateModified(+tz!), articleSection, inLanguage, image, description, articleBody, sameAs, about/mentions, url` verbatim. Require ISO8601+tz, typed author.
- **IPTC Media Topics as topic backbone**: ~1200 terms, 17 tops, SKOS/RDF, quarterly. LLM zero-shot to 17 tops, then L2-L3 only if conf>0.7. Keep full path e.g. `economy > central banking > rates`.
- **SKOS as tag thesaurus**: `Concept{prefLabel, altLabels[], definition, broader, narrower, related, exactMatch(QID/medtop)}`. Solves folksonomy chaos.
- **PKM lesson (Obsidian/Logseq/Roam/Zettelkasten)**: ingest creates Literature notes (1/source); LLM proposes Permanent/Atomic candidates (1 claim/idea); human promotes. Tags sparing, links for ideas.

## Types

`Article` (1/source: headline, url_canonical, source_id, author_ids[], published/modified_at, lang, section, summary, body_ref, images[], hash),
`Source` (feed/outlet: name, feed_url, homepage, reliability 0-1, bias_note),
`Creator` (Person|Org: name, qid?, aliases[]),
`Place/Event/Product/Work` (thin, qid + coords/date),
`Topic` (SKOS+IPTC: prefLabel, altLabels[], iptc_id?, qid?, broader?),
`Concept` (personal tag, SKOS),
`Claim` (atomic: text, stance fact|opinion|prediction, importance, quote_spans[]),
`Evidence` (quote, locator, image_id?),
`Image` (url, phash, caption, ocr_text?, embedding_ref, rights?),
`FeedItemState` (per-user: unread|skimmed|saved|archived, rating, annotations[]).

## Relations (LLM allow-list)

`authoredBy, publishedBy, about, mentions, hasClaim, supportedBy/refutedBy, derivedFrom, sameAs, relatedTo, broaderThan/narrowerThan, containsImage, savedIn, observedAt, locatedIn`.

New type only if it answers a competency question existing types can't. Else `Concept + relation`.

## Dedup + personalization

- Article L1: canonical URL (strip utm, resolve redirects) + content_hash unique. L2: SimHash(title+200ch)<3bits OR embedding>0.93 in 24h → merge under earliest, keep `duplicates[]`.
- Entity: block by norm name+type, compare embedding+coherence, keep `aliases[], qid?, merged_from[]`. Images: phash+CLIP.
- Interest: explicit follows + implicit frecency (click/dwell/save/cmd+k) → `user_interest_vector`; show `Why saved? (matched X/Y)` + one-click mute.

## Provenance minimum (PROV-lite per Claim)

`fetched_at, source_url, canonical_url, content_hash, parser_version, extractor_model+prompts_hash, human_edited?, quote+offsets, valid_from/valid_to, confidence high|medium|low, source_class primary|secondary|synthesis|external`.
