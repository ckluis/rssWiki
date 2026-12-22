// Bundles the real extractor for the demo on the project page (docs/index.html).
// Run after changing app/utils/derive.ts: npm run build:site
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

let at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

await build({
  stdin: {
    contents: `import { countNames, deriveClaims, deriveEntities } from './derive.ts'
      window.rssWiki = { countNames, deriveClaims, deriveEntities }`,
    resolveDir: at('../utils'),
  },
  bundle: true,
  minify: true,
  platform: 'browser',
  outfile: at('../../../docs/extractor.js'),
  // The browser has no RSSWIKI_DOMAIN, so the page always uses the starter.
  plugins: [
    {
      name: 'starter-domain',
      setup(b) {
        b.onResolve({ filter: /domain\/index\.ts$/ }, () => ({ path: at('../domains/starter/index.ts') }))
      },
    },
  ],
})
