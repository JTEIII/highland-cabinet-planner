import { finishCode } from './finishes'
import type { Finish } from './types'

const STAR_SKU = /^(DEP|PNL|REP|TF)/

/** Portal catalog body: panel, skin, and tall-filler dimension hyphens become asterisks. */
export function portalCatalogCode(catalogSku: string): string {
  if (STAR_SKU.test(catalogSku)) return catalogSku.replaceAll('-', '*')
  return catalogSku
}

/** Flat-pack Highland portal SKU. Never appends an assembled `-AS` suffix. */
export function formatPortalSku(finish: Finish, catalogSku: string): string {
  return `${finishCode(finish)}-${portalCatalogCode(catalogSku)}`
}
