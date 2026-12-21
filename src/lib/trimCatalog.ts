import { getSku, HIGHLAND_CATALOG } from './catalog'
import { upperFinishOf } from './finishes'
import { newId } from './ids'
import type { Finish, Layout, PlacedItem, TrimItem } from './types'

export const MAX_TRIM_ITEMS = 40
export const MAX_TRIM_QTY = 99
export const MAX_TRIM_NOTE_CHARS = 120

export interface TrimPreset {
  sku: string
  label: string
  upper: boolean
}

/** Quick-add presets limited to SKUs that exist in the 205-item Highland catalog. */
export const TRIM_PRESETS: TrimPreset[] = [
  { sku: 'TK8', label: 'Toe Kick 8\'', upper: false },
  { sku: 'SM8', label: 'Scribe Molding 8\'', upper: false },
  { sku: 'DEP24-34.5-1/4', label: 'Base End Skin', upper: false },
  { sku: 'DEP12-42-1/4', label: '42" Wall End Skin', upper: true },
  { sku: 'DEP24-96-1/4', label: 'Tall End Skin', upper: false },
  { sku: 'PNL24-96-1/4', label: 'Vertical Grain Panel', upper: false },
  { sku: 'SCM 2-1/4', label: 'Crown 2-1/4"', upper: true },
  { sku: 'BM8', label: 'Base Molding 8\'', upper: false },
  { sku: 'QRM8', label: 'Quarter Round 8\'', upper: false },
  { sku: 'OCM8', label: 'Outside Corner 8\'', upper: false },
  { sku: 'LM8', label: 'Light Rail 8\'', upper: true },
]

export function isTrimCatalogSku(sku: string): boolean {
  const item = getSku(sku)
  if (!item || item.isSynthetic) return false
  return item.category.startsWith('Panel') || item.category.startsWith('Moulding')
}

export function trimCatalogSkus(): string[] {
  return HIGHLAND_CATALOG.filter((item) => item.category.startsWith('Panel') || item.category.startsWith('Moulding')).map((item) => item.code)
}

export function defaultTrimFinish(layout: Layout, sku: string): Finish {
  const preset = TRIM_PRESETS.find((row) => row.sku === sku)
  if (preset?.upper) return upperFinishOf(layout)
  if (sku.startsWith('DEP12') || sku.startsWith('LM') || sku.startsWith('SCM')) return upperFinishOf(layout)
  return layout.finish
}

function isSyntheticFootprint(item: PlacedItem): boolean {
  const catalog = getSku(item.sku)
  return Boolean(catalog?.isSynthetic)
}

function lowerLinearInches(layout: Layout): number {
  let total = 0
  const add = (item: PlacedItem) => {
    if (item.run !== 'lower' || isSyntheticFootprint(item)) return
    total += item.widthIn
  }
  for (const wall of layout.walls) for (const item of wall.items) add(item)
  if (layout.island?.enabled) for (const item of layout.island.items) add(item)
  return total
}

function exposedRunEnds(items: PlacedItem[], run: 'lower' | 'upper', wallLength: number): number {
  const row = items.filter((item) => item.run === run && !isSyntheticFootprint(item)).sort((a, b) => a.offsetIn - b.offsetIn)
  if (row.length === 0) return 0
  const first = row[0]
  const last = row[row.length - 1]
  let ends = 0
  if (first.offsetIn > 0.5) ends += 1
  if (last.offsetIn + last.widthIn < wallLength - 0.5) ends += 1
  return ends
}

function hasTallRun(items: PlacedItem[]): boolean {
  return items.some((item) => item.run === 'lower' && item.heightIn >= 84 && !isSyntheticFootprint(item))
}

/** Estimate toe kick, scribe, and exposed 1/4" end skins from the placed layout. */
export function suggestTrimFromLayout(layout: Layout): TrimItem[] {
  const suggestions: TrimItem[] = []
  const push = (sku: string, qty: number, note: string) => {
    if (qty < 1 || !isTrimCatalogSku(sku)) return
    suggestions.push({
      id: newId('trim'),
      sku,
      qty: Math.min(MAX_TRIM_QTY, qty),
      finish: defaultTrimFinish(layout, sku),
      note,
    })
  }

  const lowerIn = lowerLinearInches(layout)
  if (lowerIn > 0) push('TK8', Math.ceil(lowerIn / 96), 'Suggested from base, vanity, and island runs')

  let scribeIn = 0
  let baseEnds = 0
  let upperEnds = 0
  let tallEnds = 0
  for (const wall of layout.walls) {
    const lowers = wall.items.filter((item) => item.run === 'lower' && !isSyntheticFootprint(item))
    const uppers = wall.items.filter((item) => item.run === 'upper' && !isSyntheticFootprint(item))
    scribeIn += lowers.reduce((sum, item) => sum + item.widthIn, 0) + uppers.reduce((sum, item) => sum + item.widthIn, 0)
    baseEnds += exposedRunEnds(wall.items, 'lower', wall.lengthIn)
    upperEnds += exposedRunEnds(wall.items, 'upper', wall.lengthIn)
    if (hasTallRun(wall.items)) tallEnds += exposedRunEnds(wall.items, 'lower', wall.lengthIn)
  }
  if (layout.island?.enabled && layout.island.items.some((item) => item.run === 'lower' && !isSyntheticFootprint(item))) {
    baseEnds += 2
    scribeIn += layout.island.items.filter((item) => item.run === 'lower').reduce((sum, item) => sum + item.widthIn, 0)
  }

  if (scribeIn > 0) push('SM8', Math.ceil(scribeIn / 96), 'Suggested from cabinet runs')
  if (baseEnds > 0) push('DEP24-34.5-1/4', baseEnds, 'Suggested exposed base ends')
  if (upperEnds > 0 && layout.room.upperHeightIn === 42) push('DEP12-42-1/4', upperEnds, 'Suggested exposed wall ends')
  if (tallEnds > 0) push('DEP24-96-1/4', tallEnds, 'Suggested exposed tall ends')
  return suggestions.slice(0, MAX_TRIM_ITEMS)
}

export function upsertTrimItem(trim: TrimItem[] | undefined, next: TrimItem): TrimItem[] {
  const rows = [...(trim ?? [])]
  const index = rows.findIndex((row) => row.sku === next.sku && row.finish === next.finish)
  if (index >= 0) {
    const qty = Math.min(MAX_TRIM_QTY, rows[index].qty + next.qty)
    rows[index] = { ...rows[index], qty, note: next.note ?? rows[index].note }
    return rows
  }
  if (rows.length >= MAX_TRIM_ITEMS) return rows
  return [...rows, next]
}
