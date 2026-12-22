import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import { routes } from '../../routes.ts'
import { authConfigured, isOwnerRequest, ownerCookieHeader, ownerToken, safeEqual } from '../../middleware/owner.ts'
import { OwnerPage } from './page.tsx'
import { domain } from '../../domain/index.ts'

export default createController(routes.owner, {
  actions: {
    async index(context) {
      let locked = !isOwnerRequest(context.request)
      return context.render(
        <OwnerPage
          locked={locked}
          notice={authConfigured() ? null : 'No owner token is configured (RSSWIKI_OWNER_TOKEN) — every browser is treated as the owner. Set the token before exposing this port.'}
          head={{ description: `Owner access for ${domain.site.title}.`, canonical: `${context.url.origin}/owner`, noindex: true }}
        />,
      )
    },
    async unlock(context) {
      let fd = context.get(FormData)
      let token = (fd?.get('token')?.toString() ?? '').trim()
      if (!authConfigured() || !safeEqual(token, ownerToken())) {
        return context.render(
          <OwnerPage locked notice="Wrong token." head={{ description: `Owner access for ${domain.site.title}.`, canonical: `${context.url.origin}/owner`, noindex: true }} />,
          { status: 403 },
        )
      }
      let res = redirect(routes.owner.index.href(), 303)
      res.headers.append('Set-Cookie', ownerCookieHeader(token, false, context.url.protocol === 'https:' || context.request.headers.get('x-forwarded-proto') === 'https'))
      return res
    },
    async lock(context) {
      let res = redirect(routes.owner.index.href(), 303)
      res.headers.append('Set-Cookie', ownerCookieHeader('', true))
      return res
    },
  },
})
