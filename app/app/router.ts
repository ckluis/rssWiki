import { createRouter, type MiddlewareContext } from 'remix/router'
import { cop } from 'remix/middleware/cop'
import { formData } from 'remix/middleware/form-data'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'

import controller from './actions/controller.tsx'
import apiController from './actions/api/controller.tsx'
import ownerController from './actions/owner/controller.tsx'
import queueController from './actions/queue/controller.tsx'
import { sitemapsController } from './actions/seo/controller.tsx'
import sourcesController from './actions/sources/controller.tsx'
import topicsController from './actions/topics/controller.tsx'
import weekController from './actions/week/controller.tsx'
import wikiController from './actions/wiki/controller.tsx'
import { assets } from './assets.ts'
import { domainWeb } from './domain/web.ts'
import { loadDatabase } from './middleware/database.ts'
import { routes } from './routes.ts'

const renderMiddleware = render({ assets })
type AppContext = MiddlewareContext<[typeof renderMiddleware]>

declare module 'remix/router' {
  interface RouterTypes {
    context: AppContext
  }
}

export const router = createRouter<AppContext>({
  // cop: other websites can't post to this one through the owner's browser.
  middleware: [staticFiles('./public', { index: false }), cop(), formData(), loadDatabase(), renderMiddleware],
})

// Domain routes first: the core's catch-all must stay last.
domainWeb.register?.(router)
router.map(routes, controller)
router.map(routes.sources, sourcesController)
router.map(routes.queue, queueController)
router.map(routes.owner, ownerController)
router.map(routes.week, weekController)
router.map(routes.sitemaps, sitemapsController)
router.map(routes.wiki, wikiController)
router.map(routes.topics, topicsController)
router.map(routes.api, apiController)
