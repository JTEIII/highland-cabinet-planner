import { describe, expect, it } from 'vitest'
import { bomToCsv, bomToTsv, buildBom, highlandOrderBom } from '../bom'
import { remapWallSkuHeight } from '../catalog'
import { collectWarnings } from '../collisions'
import { fillerCapNotice, fillerForGap } from '../fillers'
import { cornerEndForItem, cornerFootprint, elevationBoxes, itemVerticalSpan } from '../geometry'
import { fitBoxLabel } from '../labels'
import { fillRemainingGap, placeIslandFiller, placeSku, placeSkuOnIsland } from '../layout'
import { createLayoutFromPreset, toggleIsland } from '../rooms'
import { createSampleLShape } from '../sample'
import { importLayoutJson } from '../storage'

describe('SKU placement preserves catalog heights', () => {
  it('does not rewrite bridge, fridge-wall, or OTR SKUs on a 42 inch kitchen', () => {
    let layout = createLayoutFromPreset('single-wall')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'W3024', 'upper', 0)
    layout = placeSku(layout, wallId, 'W3012', 'upper', 30)
    layout = placeSku(layout, wallId, 'W361224', 'upper', 48)
    layout = placeSku(layout, wallId, 'OTR30', 'upper', 84)
    const items = layout.walls[0].items
    expect(items.find((i) => i.sku === 'W3024')?.heightIn).toBe(24)
    expect(items.find((i) => i.sku === 'W3012')?.heightIn).toBe(12)
    expect(items.find((i) => i.sku === 'W361224')?.heightIn).toBe(12)
    expect(items.find((i) => i.sku === 'OTR30')?.heightIn).toBe(17)
    expect(items.some((i) => i.sku === 'W3042')).toBe(false)
    expect(remapWallSkuHeight('W3024', 42)).toBe('W3024')
    expect(remapWallSkuHeight('W361224', 42)).toBe('W361224')
    expect(remapWallSkuHeight('W3036', 42)).toBe('W3042')
  })

  it('does not warn when a fridge wall cabinet sits above a fridge', () => {
    let layout = createLayoutFromPreset('single-wall')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'FRIDGE36', 'lower', 0)
    layout = placeSku(layout, wallId, 'W361224', 'upper', 0)
    const fridge = layout.walls[0].items.find((i) => i.sku === 'FRIDGE36')!
    const bridge = layout.walls[0].items.find((i) => i.sku === 'W361224')!
    expect(itemVerticalSpan(fridge, layout.room).top).toBe(70)
    expect(itemVerticalSpan(bridge, layout.room).bottom).toBeGreaterThanOrEqual(84)
    const warnings = collectWarnings(layout)
    expect(warnings.some((w) => w.message.includes('FRIDGE36 collides'))).toBe(false)
  })
})

describe('base filler elevation height', () => {
  it('draws TF6-96 at base height while keeping the stock SKU', () => {
    const sample = createSampleLShape()
    const wallA = sample.walls.find((w) => w.role === 'north')!
    const box = elevationBoxes(wallA, sample.room).find((b) => b.item.sku === 'TF6-96')
    expect(box?.h).toBe(sample.room.baseHeightIn)
    expect(box?.h).toBe(34.5)
    expect(box?.y).toBe(sample.room.ceilingHeightIn - 34.5)
    expect(buildBom(sample).some((r) => r.sku === 'TF6-96')).toBe(true)
  })
})

describe('corner footprints and mid-wall warning', () => {
  it('draws lazy susan as an L, diagonal corner as a pentagon, and blind corner as a rectangle', () => {
    const sample = createSampleLShape()
    const wallA = sample.walls.find((w) => w.role === 'north')!
    const susan = wallA.items.find((i) => i.sku === 'BLS36')!
    const diagonal = wallA.items.find((i) => i.sku === 'WDC2442')!
    expect(cornerFootprint(wallA, susan, sample)?.points).toHaveLength(6)
    expect(cornerFootprint(wallA, diagonal, sample)?.points).toHaveLength(5)

    let layout = createLayoutFromPreset('l-shape')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'BBC36', 'lower', 0)
    const bbc = layout.walls[0].items.find((i) => i.sku === 'BBC36')!
    expect(cornerFootprint(layout.walls[0], bbc, layout)?.points).toHaveLength(4)
  })

  it('returns null and warns when a corner cabinet is not at a wall end', () => {
    let layout = createLayoutFromPreset('single-wall')
    const wall = { ...layout.walls[0], lengthIn: 120 }
    layout = { ...layout, walls: [wall] }
    layout = {
      ...layout,
      walls: [{
        ...wall,
        items: [{ id: 'mid', sku: 'BLS36', run: 'lower', offsetIn: 40, widthIn: 36, heightIn: 34.5, depthIn: 24 }],
      }],
    }
    expect(cornerEndForItem(layout.walls[0], layout.walls[0].items[0])).toBeNull()
    expect(collectWarnings(layout).some((w) => w.message.includes('should sit at a wall end'))).toBe(true)
  })
})

describe('opening collisions use vertical spans', () => {
  it('flags an upper cabinet over a door and a base under a low window', () => {
    let layout = createLayoutFromPreset('single-wall')
    layout = {
      ...layout,
      walls: [{
        ...layout.walls[0],
        lengthIn: 120,
        openings: [
          { id: 'door', kind: 'door', offsetIn: 0, widthIn: 32, heightIn: 80, sillIn: 0 },
          { id: 'win', kind: 'window', offsetIn: 48, widthIn: 36, heightIn: 30, sillIn: 24 },
        ],
        items: [
          { id: 'up', sku: 'W3042', run: 'upper', offsetIn: 0, widthIn: 30, heightIn: 42, depthIn: 12 },
          { id: 'base', sku: 'B36', run: 'lower', offsetIn: 48, widthIn: 36, heightIn: 34.5, depthIn: 24 },
        ],
      }],
    }
    const warnings = collectWarnings(layout)
    expect(warnings.some((w) => w.message.includes('W3042') && w.message.includes('door'))).toBe(true)
    expect(warnings.some((w) => w.message.includes('B36') && w.message.includes('window'))).toBe(true)
  })
})

describe('JSON import errors', () => {
  it('throws on invalid JSON instead of returning a layout', () => {
    expect(() => importLayoutJson('{not json')).toThrow()
    expect(() => importLayoutJson('{"version":2}')).toThrow(/Highland layout/)
  })
})

describe('order list, labels, filler cap, and island placement', () => {
  it('keeps synthetic appliances out of the Highland order CSV and TSV', () => {
    const rows = buildBom(createSampleLShape())
    const order = highlandOrderBom(rows)
    expect(order.some((r) => r.sku === 'RANGE30')).toBe(false)
    expect(order.some((r) => r.sku === 'BLS36')).toBe(true)
    expect(bomToCsv(order)).not.toContain('RANGE30')
    expect(bomToTsv(order)).not.toContain('DW24')
    expect(rows.some((r) => r.sku === 'RANGE30')).toBe(true)
  })

  it('fits narrow labels inside the box width', () => {
    const filler = fitBoxLabel('F 6"', 6)
    const wall = fitBoxLabel('W1242', 12)
    expect(filler.text.length).toBeLessThanOrEqual(4)
    expect(filler.fontSize * filler.text.length * 0.62).toBeLessThanOrEqual(6)
    expect(wall.fontSize * wall.text.length * 0.62).toBeLessThanOrEqual(12)
  })

  it('caps a wide remaining gap at 6 inches and reports the cap', () => {
    expect(fillerForGap(10, 'lower', 42)?.cutWidthIn).toBe(6)
    expect(fillerCapNotice(10)).toMatch(/stop at 6/)
    expect(fillerCapNotice(1.5)).toBeNull()
    let layout = createLayoutFromPreset('single-wall')
    layout = { ...layout, walls: [{ ...layout.walls[0], lengthIn: 48 }] }
    layout = fillRemainingGap(layout, layout.walls[0].id, 'lower')
    expect(layout.walls[0].items[0]?.widthIn).toBe(6)
  })

  it('places and edits base cabinets and fillers on an enabled island', () => {
    let layout = toggleIsland(createLayoutFromPreset('kitchen-island'), true)
    layout = placeSkuOnIsland(layout, 'B30')
    layout = placeIslandFiller(layout, 1.5)
    expect(layout.island?.items.map((i) => i.sku)).toEqual(['B30', 'CUT-WF330'])
    expect(layout.island?.items[1]?.stockSku).toBe('WF330')
    expect(layout.island?.items[1]?.heightIn).toBe(30)
  })
})
