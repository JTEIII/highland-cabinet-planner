import { getSku } from './catalog'
import type { PlacedItem } from './types'

export function isPlanFiller(item: PlacedItem): boolean {
  const sku = getSku(item.sku)
  return Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(sku?.isFiller)
}

/** Cabinets and appliances show the SKU. Fillers keep their cut or stock label. */
export function planItemLabelText(item: PlacedItem): string {
  if (isPlanFiller(item)) return item.label ?? `F ${item.widthIn}"`
  return item.sku
}

export function islandItemFill(item: PlacedItem): string {
  const sku = getSku(item.sku)
  if (isPlanFiller(item)) return '#f4b860'
  if (sku?.isAppliance) return '#d9e4ea'
  return '#e7d7b4'
}
