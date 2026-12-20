import { describe, expect, it } from 'vitest'
import { collectWarnings } from '../collisions'
import { runMath, snapAlongRun } from '../geometry'
import { labelFitsBox } from '../labels'
import { addOpening, deleteItem, placeCustomFiller, placeSkuOnIsland, setCustomFillerWidth, updateOpening } from '../layout'
import { formatRunReadout } from '../readout'
import { filterTrayItems } from '../tray'
import { createLayoutFromPreset, toggleIsland } from '../rooms'

describe('narrow labels stay inside the box', () => {
  it('fits W1242 and narrow fillers without overflowing', () => {
    expect(labelFitsBox('W1242', 12)).toBe(true)
    expect(labelFitsBox('W0930', 9)).toBe(true)
    expect(labelFitsBox('F 6"', 6)).toBe(true)
    expect(labelFitsBox('F 3"', 3)).toBe(true)
  })
})

describe('island bounds and overlap', () => {
  it('keeps island cabinets inside the island length', () => {
    let layout = toggleIsland(createLayoutFromPreset('kitchen-island'), true)
    layout = { ...layout, island: { ...layout.island!, widthIn: 48 } }
    layout = placeSkuOnIsland(layout, 'B36', 30)
    const item = layout.island!.items[0]
    expect(item.offsetIn + item.widthIn).toBeLessThanOrEqual(48)
  })

  it('warns when island items overlap or pass the island end', () => {
    let layout = toggleIsland(createLayoutFromPreset('kitchen-island'), true)
    layout = {
      ...layout,
      island: {
        ...layout.island!,
        widthIn: 60,
        items: [
          { id: 'a', sku: 'B30', run: 'lower', offsetIn: 0, widthIn: 30, heightIn: 34.5, depthIn: 24 },
          { id: 'b', sku: 'B24', run: 'lower', offsetIn: 20, widthIn: 24, heightIn: 34.5, depthIn: 24 },
          { id: 'c', sku: 'B18', run: 'lower', offsetIn: 50, widthIn: 18, heightIn: 34.5, depthIn: 24 },
        ],
      },
    }
    const warnings = collectWarnings(layout)
    expect(warnings.some((w) => w.message.includes('overlaps'))).toBe(true)
    expect(warnings.some((w) => w.message.includes('island end'))).toBe(true)
  })
})

describe('remaining gap updates with filler edits', () => {
  it('updates remaining inches immediately when a filler is added, resized, or removed', () => {
    let layout = createLayoutFromPreset('single-wall')
    layout = { ...layout, walls: [{ ...layout.walls[0], lengthIn: 40 }] }
    const wallId = layout.walls[0].id
    expect(runMath(layout, layout.walls[0], 'lower').remainingIn).toBe(40)

    layout = placeCustomFiller(layout, wallId, 1.5, 'lower')
    const filler = layout.walls[0].items[0]
    expect(runMath(layout, layout.walls[0], 'lower').remainingIn).toBe(38.5)

    layout = setCustomFillerWidth(layout, wallId, filler.id, 3)
    expect(runMath(layout, layout.walls[0], 'lower').remainingIn).toBe(37)

    layout = deleteItem(layout, wallId, filler.id)
    expect(runMath(layout, layout.walls[0], 'lower').remainingIn).toBe(40)
  })

  it('snaps dragged offsets to quarter inches and nearby anchors', () => {
    expect(snapAlongRun(10.1, 12, 48)).toBe(10)
    expect(snapAlongRun(0.4, 12, 48, [0])).toBe(0)
  })
})

describe('typed opening offsets stay on the wall', () => {
  it('clamps negative and oversized inches-from-corner values', () => {
    let layout = createLayoutFromPreset('single-wall')
    layout = { ...layout, walls: [{ ...layout.walls[0], lengthIn: 120 }] }
    const wallId = layout.walls[0].id
    layout = addOpening(layout, wallId, { kind: 'window', offsetIn: 24, widthIn: 36, heightIn: 36, sillIn: 42 })
    const openingId = layout.walls[0].openings[0].id

    layout = updateOpening(layout, wallId, openingId, { offsetIn: -20 })
    expect(layout.walls[0].openings[0].offsetIn).toBe(0)

    layout = updateOpening(layout, wallId, openingId, { offsetIn: 500 })
    expect(layout.walls[0].openings[0].offsetIn).toBe(84)
  })
})

describe('wall tray lists every matching upper', () => {
  it('shows all 42 inch uppers and wall corners without a 40-item cap', () => {
    const defaults = filterTrayItems('', 'Wall', '', 42, false)
    const codes = defaults.map((item) => item.code)
    expect(codes).toEqual(expect.arrayContaining(['W0942', 'W1242', 'W4242', 'WBC3042', 'WDC2442', 'WLS2442']))
    expect(codes).not.toContain('W0930')
    expect(codes).not.toContain('W1236')

    const allHeights = filterTrayItems('', 'Wall', '', 42, true)
    expect(allHeights.length).toBeGreaterThan(40)
    expect(allHeights.map((item) => item.code)).toEqual(expect.arrayContaining(['W0930', 'W1236', 'W1242', 'WDC2442']))
  })
})

describe('over-length readout', () => {
  it('formats OVER BY instead of a negative remaining value', () => {
    expect(formatRunReadout('Lower', { wallLengthIn: 120, usedIn: 126, remainingIn: -6, over: true })).toBe(
      'Lower: Wall 120" | Used 126" | OVER BY 6"',
    )
    expect(formatRunReadout('Lower', { wallLengthIn: 72, usedIn: 72, remainingIn: 0, over: false }, 'Island')).toBe(
      'Lower: Island 72" | Used 72" | Remaining 0"',
    )
  })
})
