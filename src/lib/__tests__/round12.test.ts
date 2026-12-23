import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CATALOG_SKU_COUNT, HIGHLAND_CATALOG, getSku } from '../catalog'
import { fitBoxLabel } from '../labels'
import { islandItemFill, planItemLabelText } from '../planLabels'
import type { PlacedItem } from '../types'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function item(partial: Partial<PlacedItem> & Pick<PlacedItem, 'sku'>): PlacedItem {
  return {
    id: partial.id ?? partial.sku,
    run: 'lower',
    offsetIn: 0,
    widthIn: partial.widthIn ?? getSku(partial.sku)?.widthIn ?? 12,
    heightIn: partial.heightIn ?? getSku(partial.sku)?.heightIn ?? 34.5,
    depthIn: partial.depthIn ?? getSku(partial.sku)?.depthIn ?? 24,
    ...partial,
  }
}

describe('island plan labels', () => {
  it('shows cabinet and appliance SKUs even when a custom label is set', () => {
    const base = item({ sku: 'B12', label: 'Finish note', widthIn: 12 })
    const sink = item({ sku: 'SB36', label: 'Luxe', widthIn: 36 })
    const dishwasher = item({ sku: 'DW24', label: 'Dishwasher 24"', widthIn: 24 })

    expect(planItemLabelText(base)).toBe('B12')
    expect(planItemLabelText(sink)).toBe('SB36')
    expect(planItemLabelText(dishwasher)).toBe('DW24')
    expect(fitBoxLabel(planItemLabelText(base), Math.max(base.widthIn, 6)).text).toBe('B12')
    expect(fitBoxLabel(planItemLabelText(sink), Math.max(sink.widthIn, 6)).text).toBe('SB36')
    expect(fitBoxLabel(planItemLabelText(dishwasher), Math.max(dishwasher.widthIn, 6)).text).toBe('DW24')
    expect(islandItemFill(dishwasher)).toBe('#d9e4ea')
    expect(islandItemFill(base)).toBe('#e7d7b4')
  })

  it('keeps filler labels on cut and stock island fillers', () => {
    const cut = item({
      sku: 'CUT-WF330',
      stockSku: 'WF330',
      cutWidthIn: 1.5,
      widthIn: 1.5,
      label: 'F 1.5"',
    })
    const stock = item({
      sku: 'WF330',
      stockSku: 'WF330',
      cutWidthIn: 3,
      widthIn: 3,
      label: 'F 3"',
    })
    expect(planItemLabelText(cut)).toBe('F 1.5"')
    expect(planItemLabelText(stock)).toBe('F 3"')
    expect(fitBoxLabel(planItemLabelText(cut), Math.max(cut.widthIn, 6)).text).toBe('1.5"')
    expect(islandItemFill(cut)).toBe('#f4b860')
  })

  it('uses the island SKU label helper in PlanView and keeps elevation cabinets on item.sku', () => {
    const plan = readFileSync(join(root, 'src/components/PlanView.tsx'), 'utf8')
    const elevation = readFileSync(join(root, 'src/components/ElevationView.tsx'), 'utf8')
    const app = readFileSync(join(root, 'src/App.tsx'), 'utf8')
    expect(plan).toContain('planItemLabelText(item)')
    expect(plan).toContain('islandItemFill(item)')
    expect(plan).toContain('isSinkSku(item)')
    expect(plan).not.toContain('fitBoxLabel(item.label ?? item.sku')
    expect(elevation).toContain('fitBoxLabel(box.item.sku, box.w)')
    expect(elevation).toContain('fillerCalloutLabel(box.item)')
    expect(app).toContain('room.island.items.map((item) => `${item.sku} @ ${formatInches(item.offsetIn)}`)')
    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(CATALOG_SKU_COUNT).toBe(205)
  })
})
