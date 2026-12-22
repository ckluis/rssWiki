# Domains

A domain is one folder that points the wiki at a subject. Copy the starter:

```sh
cp -r app/domains/starter app/domains/gardens
RSSWIKI_DOMAIN=gardens RSSWIKI_DB=./db/gardens.db npm run dev
```

| File | Exports | Holds |
|---|---|---|
| `index.ts` | `domain` | Feeds, vocabulary, page copy, tag kinds. No database or page imports. |
| `data.ts` | `data` | Optional: extra migrations, facts for topic pages, extra digest fields. |
| `web.tsx` | `web` | Optional: extra routes, and sections for the topic and weekly pages. |

Set `domain.id` to the folder name. The types in `app/domain/types.ts` document
every field.

You don't have to list any names: people, companies and products that recur in
an article are found on their own, and become topics once a second article
mentions them. Add to `gazetteer` when you want a name to have a kind, an
alias or a parent. Then run `npm run rederive` to apply it to articles already read.

A database belongs to the domain that created it. Use one `RSSWIKI_DB` per
domain.
