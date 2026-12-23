import { describe, expect, it } from 'vitest'
import { CATALOG_SKU_COUNT, HIGHLAND_CATALOG } from '../catalog'
import { applyDefaultWallFillers, fridgeBayCanPlace, placeFridgeBay } from '../defaultFillers'
import { collectFillerCuts, consolidateFillerCuts } from '../fillerConsolidation'
import { elevationBoxes } from '../geometry'
import { placeSku, switchUpperHeight } from '../layout'
import { createLayoutFromPreset } from '../rooms'
import { createSampleLShape } from '../sample'
import { decodeLayoutFromUrlOrToken, encodeLayoutToHash } from '../shareLink'
import { buildRoomOrder } from '../orderBom'

function emptyWall(upperHeight: 30 | 36 | 42 = 42) {
  let layout = createLayoutFromPreset('single-wall', 'Filler rules')
  layout = {
    ...layout,
    room: { ...layout.room, upperHeightIn: upperHeight },
    walls: [{ ...layout.walls[0], lengthIn: 120, items: [] }],
  }
  return layout
}

describe('default wall fillers and 39 inch fridge bay', () => {
  it('adds 1 inch wall-butt fillers for base, 42 inch uppers, and 36 inch uppers', () => {
    let base = emptyWall(42)
    const wallId = base.walls[0].id
    base = placeSku(base, wallId, 'B30', 'lower', 0)
    base = applyDefaultWallFillers(base, wallId)
    const baseFiller = base.walls[0].items.find((item) => item.run === 'lower' && item.stockSku)
    const baseCab = base.walls[0].items.find((item) => item.sku === 'B30')
    expect(baseFiller).toMatchObject({ sku: 'CUT-WF330', stockSku: 'WF330', cutWidthIn: 1, heightIn: 30, offsetIn: 0 })
    expect(baseCab?.offsetIn).toBe(1)

    let upper42 = emptyWall(42)
    upper42 = placeSku(upper42, upper42.walls[0].id, 'W3042', 'upper', 90)
    upper42 = applyDefaultWallFillers(upper42)
    const filler42 = upper42.walls[0].items.find((item) => item.stockSku === 'WF342')
    expect(filler42).toMatchObject({ sku: 'CUT-WF342', cutWidthIn: 1, heightIn: 42 })
    expect(filler42?.offsetIn).toBe(119)
    expect(upper42.walls[0].items.find((item) => item.sku === 'W3042')?.offsetIn).toBe(89)

    let upper36 = emptyWall(36)
    upper36 = placeSku(upper36, upper36.walls[0].id, 'W3036', 'upper', 0)
    upper36 = applyDefaultWallFillers(upper36)
    const filler36 = upper36.walls[0].items.find((item) => item.stockSku === 'WF336')
    expect(filler36).toMatchObject({ sku: 'CUT-WF336', cutWidthIn: 1, heightIn: 36, offsetIn: 0 })
    expect(upper36.walls[0].items.find((item) => item.sku === 'W3036')?.offsetIn).toBe(1)
  })

  it('places a 39 inch fridge bay with 24 inch WF330 cuts aligned on the elevation', () => {
    let layout = emptyWall(42)
    layout = placeFridgeBay(layout, layout.walls[0].id, 12)
    const wall = layout.walls[0]
    const fridge = wall.items.find((item) => item.sku === 'FRIDGE36')
    const upper = wall.items.find((item) => item.sku === 'W362424')
    const fillers = wall.items.filter((item) => item.stockSku === 'WF330').sort((a, b) => a.offsetIn - b.offsetIn)
    expect(fridge).toMatchObject({ offsetIn: 13.5, widthIn: 36, run: 'lower' })
    expect(upper).toMatchObject({ offsetIn: 13.5, widthIn: 36, heightIn: 24, depthIn: 24, run: 'upper' })
    expect(fillers).toHaveLength(2)
    expect(fillers.every((item) => item.cutWidthIn === 1.5 && item.heightIn === 24 && item.sku === 'CUT-WF330' && item.run === 'upper')).toBe(true)
    expect(fillers[0].offsetIn).toBe(12)
    expect(fillers[1].offsetIn).toBe(49.5)

    const boxes = elevationBoxes(wall, layout.room)
    const fillerBox = boxes.find((box) => box.item.id === fillers[0].id)
    const upperBox = boxes.find((box) => box.item.id === upper?.id)
    expect(fillerBox?.h).toBe(24)
    expect(upperBox?.h).toBe(24)
    expect(fillerBox?.y).toBe(upperBox?.y)
    expect((fillerBox?.y ?? 0) + (fillerBox?.h ?? 0)).toBe((upperBox?.y ?? 0) + (upperBox?.h ?? 0))
    const secondFillerBox = boxes.find((box) => box.item.id === fillers[1].id)
    expect(secondFillerBox?.h).toBe(24)
    expect(secondFillerBox?.y).toBe(upperBox?.y)
    expect((secondFillerBox?.y ?? 0) + (secondFillerBox?.h ?? 0)).toBe((upperBox?.y ?? 0) + (upperBox?.h ?? 0))

    const kept = switchUpperHeight(layout, 36)
    expect(kept.walls[0].items.filter((item) => item.stockSku === 'WF330').every((item) => item.heightIn === 24)).toBe(true)
  })

  it('consolidates the new cuts with kerf and leaves decoded share links unchanged', () => {
    let layout = emptyWall(42)
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'B30', 'lower', 0)
    layout = applyDefaultWallFillers(layout, wallId)
    layout = placeFridgeBay(layout, wallId, 40)
    const cuts = collectFillerCuts(layout)
    expect(cuts.some((cut) => cut.widthIn === 1 && cut.heightIn === 30 && cut.stockSku === 'WF330')).toBe(true)
    expect(cuts.filter((cut) => cut.widthIn === 1.5 && cut.heightIn === 30 && cut.stockSku === 'WF330')).toHaveLength(2)
    const packed = consolidateFillerCuts(cuts)
    expect(packed.every((piece) => piece.stockSku === 'WF330' || piece.stockSku === 'WF630')).toBe(true)
    expect(packed.reduce((sum, piece) => sum + piece.cuts.length, 0)).toBe(cuts.length)
    const order = buildRoomOrder(layout)
    expect(order.some((row) => row.sku === 'WF330' || row.sku === 'WF630')).toBe(true)
    expect(order.some((row) => row.sku === 'W362424')).toBe(true)

    let saved = emptyWall(42)
    saved = placeSku(saved, saved.walls[0].id, 'B30', 'lower', 0)
    const decoded = decodeLayoutFromUrlOrToken(encodeLayoutToHash(saved))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.layout.walls[0].items.map((item) => ({ sku: item.sku, offsetIn: item.offsetIn }))).toEqual([
      { sku: 'B30', offsetIn: 0 },
    ])
    expect(decoded.layout.walls[0].items.some((item) => item.stockSku)).toBe(false)

    const sample = createSampleLShape()
    const sampleDecoded = decodeLayoutFromUrlOrToken(encodeLayoutToHash(sample))
    expect(sampleDecoded.ok).toBe(true)
    if (!sampleDecoded.ok) return
    expect(sampleDecoded.layout.walls.map((wall) => wall.items.map((item) => item.sku))).toEqual(
      sample.walls.map((wall) => wall.items.map((item) => item.sku)),
    )

    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(CATALOG_SKU_COUNT).toBe(205)
  })

  it('keeps inside-corner cabinets seated and still fills an open far wall end', () => {
    let layout = createLayoutFromPreset('l-shape', 'Corner kitchen')
    const wallA = layout.walls.find((wall) => wall.role === 'north')!
    const wallB = layout.walls.find((wall) => wall.role === 'west')!
    layout = placeSku(layout, wallA.id, 'BLS36', 'lower', 0)
    layout = applyDefaultWallFillers(layout)
    expect(layout.walls.find((wall) => wall.id === wallA.id)?.items.find((item) => item.sku === 'BLS36')?.offsetIn).toBe(0)
    expect(layout.walls.find((wall) => wall.id === wallA.id)?.items.some((item) => item.stockSku)).toBe(false)

    layout = placeSku(layout, wallA.id, 'WDC2442', 'upper', 0)
    layout = applyDefaultWallFillers(layout)
    expect(layout.walls.find((wall) => wall.id === wallA.id)?.items.find((item) => item.sku === 'WDC2442')?.offsetIn).toBe(0)
    expect(layout.walls.find((wall) => wall.id === wallA.id)?.items.some((item) => item.run === 'upper' && item.stockSku)).toBe(false)

    layout = placeSku(layout, wallA.id, 'B30', 'lower', wallA.lengthIn - 30)
    layout = applyDefaultWallFillers(layout, wallA.id)
    const wallAItems = layout.walls.find((wall) => wall.id === wallA.id)!.items
    expect(wallAItems.find((item) => item.sku === 'BLS36')?.offsetIn).toBe(0)
    expect(wallAItems.find((item) => item.sku === 'B30')?.offsetIn).toBe(wallA.lengthIn - 31)
    expect(wallAItems.some((item) => item.run === 'lower' && item.cutWidthIn === 1 && item.offsetIn === wallA.lengthIn - 1)).toBe(true)

    layout = placeSku(layout, wallB.id, 'B24', 'lower', 36)
    layout = applyDefaultWallFillers(layout, wallB.id)
    const wallBItems = layout.walls.find((wall) => wall.id === wallB.id)!.items
    expect(wallBItems.find((item) => item.sku === 'B24')?.offsetIn).toBe(36)
    expect(wallBItems.some((item) => item.stockSku && item.offsetIn < 36)).toBe(false)

    const before = layout.walls.find((wall) => wall.id === wallA.id)!.items.map((item) => ({ sku: item.sku, offsetIn: item.offsetIn }))
    layout = applyDefaultWallFillers(layout)
    expect(layout.walls.find((wall) => wall.id === wallA.id)?.items.find((item) => item.sku === 'BLS36')?.offsetIn).toBe(0)
    expect(layout.walls.find((wall) => wall.id === wallA.id)?.items.some((item) => item.stockSku && item.offsetIn === 0)).toBe(false)
    expect(before.find((item) => item.sku === 'BLS36')?.offsetIn).toBe(0)

    let short = createLayoutFromPreset('single-wall', 'Short wall')
    short = { ...short, walls: [{ ...short.walls[0], lengthIn: 36, items: [] }] }
    expect(fridgeBayCanPlace(short, short.walls[0].id)).toBe(false)
    expect(placeFridgeBay(short, short.walls[0].id).walls[0].items).toHaveLength(0)
  })
})
