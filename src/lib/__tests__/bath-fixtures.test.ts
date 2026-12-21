import { describe, expect, it } from 'vitest'
import { bathFixtureBom, buildBom, highlandOrderBom } from '../bom'
import { BATH_FIXTURE_CODES, CATALOG_SKU_COUNT, HIGHLAND_CATALOG, getSku } from '../catalog'
import { collectWarnings } from '../collisions'
import { encodeDarrylLayout } from '../darryl'
import { computeWalkways, planBounds, wallEndPoint } from '../geometry'
import { placeSku } from '../layout'
import { createLayoutFromPreset, setWallLength } from '../rooms'
import { decodeLayoutFromUrlOrToken, encodeLayoutToHash } from '../shareLink'
import { filterTrayItems } from '../tray'
import { validateLayout } from '../validateLayout'

function closeEnough(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= 0.51
}

describe('bath vanity floorplan and fixtures', () => {
  it('builds a closed 4-wall hall bath with inward vectors pointing into the room', () => {
    const layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    expect(layout.walls).toHaveLength(4)
    expect(layout.walls.map((wall) => [wall.name, wall.role, wall.lengthIn])).toEqual([
      ['Wet Wall (Vanity)', 'north', 96],
      ['Tub Wall', 'east', 60],
      ['Opposite Wall', 'south', 96],
      ['Entry Wall', 'west', 60],
    ])

    const north = layout.walls.find((wall) => wall.role === 'north')!
    const east = layout.walls.find((wall) => wall.role === 'east')!
    const south = layout.walls.find((wall) => wall.role === 'south')!
    const west = layout.walls.find((wall) => wall.role === 'west')!

    expect(closeEnough(wallEndPoint(north, 'start'), wallEndPoint(west, 'start'))).toBe(true)
    expect(closeEnough(wallEndPoint(north, 'end'), wallEndPoint(east, 'start'))).toBe(true)
    expect(closeEnough(wallEndPoint(east, 'end'), wallEndPoint(south, 'end'))).toBe(true)
    expect(closeEnough(wallEndPoint(west, 'end'), wallEndPoint(south, 'start'))).toBe(true)

    expect(north.inwardY).toBeGreaterThan(0)
    expect(south.inwardY).toBeLessThan(0)
    expect(west.inwardX).toBeGreaterThan(0)
    expect(east.inwardX).toBeLessThan(0)

    const bounds = planBounds(layout)
    for (const wall of layout.walls) {
      const start = wallEndPoint(wall, 'start')
      const end = wallEndPoint(wall, 'end')
      expect(start.x).toBeGreaterThanOrEqual(bounds.x)
      expect(start.y).toBeGreaterThanOrEqual(bounds.y)
      expect(end.x).toBeLessThanOrEqual(bounds.x + bounds.w)
      expect(end.y).toBeLessThanOrEqual(bounds.y + bounds.h)
    }

    const walks = computeWalkways(layout)
    expect(walks.some((walk) => walk.label.includes('Wet Wall') && walk.label.includes('Opposite Wall'))).toBe(true)
    expect(walks.some((walk) => walk.label.includes('Tub Wall') && walk.label.includes('Entry Wall'))).toBe(true)
    expect(walks.every((walk) => walk.clearanceIn > 0)).toBe(true)
  })

  it('places bath fixtures beside a vanity, round-trips them, and keeps them off the Highland order list', () => {
    expect(CATALOG_SKU_COUNT).toBe(205)
    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(filterTrayItems('', 'Bath Fixtures', '', 30).map((item) => item.code).sort()).toEqual([...BATH_FIXTURE_CODES].sort())

    let layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    const wet = layout.walls.find((wall) => wall.role === 'north')!
    const tubWall = layout.walls.find((wall) => wall.role === 'east')!
    layout = placeSku(layout, wet.id, 'VSB30', 'lower', 0)
    layout = placeSku(layout, wet.id, 'TOILET', 'lower', 36)
    layout = placeSku(layout, wet.id, 'TUB30', 'lower', 60)
    layout = placeSku(layout, tubWall.id, 'TUB60', 'lower', 0)
    const opposite = layout.walls.find((wall) => wall.role === 'south')!
    layout = placeSku(layout, opposite.id, 'SHOWER36', 'lower', 0)
    layout = placeSku(layout, opposite.id, 'SHOWER60', 'lower', 36)

    const placed = layout.walls.flatMap((wall) => wall.items.map((item) => item.sku))
    expect(placed).toEqual(expect.arrayContaining(['VSB30', 'TOILET', 'TUB30', 'TUB60', 'SHOWER36', 'SHOWER60']))
    expect(getSku('TOILET')).toMatchObject({ widthIn: 18, heightIn: 30, depthIn: 28, isSynthetic: true })
    expect(getSku('TUB60')).toMatchObject({ widthIn: 60, heightIn: 18, depthIn: 30, isSynthetic: true })
    expect(getSku('TUB30')).toMatchObject({ widthIn: 30, heightIn: 18, depthIn: 60, isSynthetic: true })
    expect(getSku('SHOWER36')).toMatchObject({ widthIn: 36, heightIn: 80, depthIn: 36, isSynthetic: true })
    expect(getSku('SHOWER60')).toMatchObject({ widthIn: 60, heightIn: 80, depthIn: 32, isSynthetic: true })

    const checked = validateLayout(layout)
    expect(checked.ok).toBe(true)

    const decoded = decodeLayoutFromUrlOrToken(encodeLayoutToHash(layout))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const decodedSkus = decoded.layout.walls.flatMap((wall) => wall.items.map((item) => item.sku))
    expect(decodedSkus).toEqual(expect.arrayContaining(['VSB30', 'TOILET', 'TUB30', 'TUB60', 'SHOWER36', 'SHOWER60']))

    const bom = buildBom(layout)
    const order = highlandOrderBom(bom)
    expect(order.map((row) => row.sku)).toEqual(['VSB30'])
    expect(order.some((row) => BATH_FIXTURE_CODES.includes(row.sku as (typeof BATH_FIXTURE_CODES)[number]))).toBe(false)
    expect(bathFixtureBom(bom).map((row) => row.sku).sort()).toEqual([...BATH_FIXTURE_CODES].sort())

    const bounds = planBounds(layout)
    const wetWall = layout.walls.find((wall) => wall.role === 'north')!
    const tub = wetWall.items.find((item) => item.sku === 'TUB30')!
    const tubFrontY = wetWall.originY + wetWall.inwardY * tub.depthIn
    expect(tubFrontY).toBeGreaterThanOrEqual(bounds.y)
    expect(tubFrontY).toBeLessThanOrEqual(bounds.y + bounds.h)
  })

  it('keeps a 32 inch hall-bath clearance ok and lets Darryl encode the vanity only', () => {
    let layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    const wet = layout.walls.find((wall) => wall.role === 'north')!
    layout = placeSku(layout, wet.id, 'VSD3621DL', 'lower', 0)
    layout = placeSku(layout, wet.id, 'TOILET', 'lower', 42)
    layout = placeSku(layout, wet.id, 'TUB30', 'lower', 66)

    const walks = computeWalkways(layout)
    const crossRoom = walks.find((walk) => walk.label.includes('Wet Wall') && walk.label.includes('Opposite Wall'))
    expect(crossRoom?.clearanceIn).toBe(32)
    expect(crossRoom?.status).toBe('ok')
    expect(walks.every((walk) => walk.clearanceIn > 0 && walk.status === 'ok')).toBe(true)

    const blocking = collectWarnings(layout).filter((warning) => warning.severity === 'error')
    expect(blocking).toEqual([])

    const encoded = encodeDarrylLayout(layout)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    expect(encoded.warnings.filter((message) => message.includes('walkway'))).toEqual([])

    const order = highlandOrderBom(buildBom(layout))
    expect(order.map((row) => row.sku)).toEqual(['VSD3621DL'])
  })

  it('keeps opposite bath walls synced and the rectangle closed after a length edit', () => {
    let layout = createLayoutFromPreset('bath-vanity', 'Hall bath')
    const wet = layout.walls.find((wall) => wall.role === 'north')!
    const entry = layout.walls.find((wall) => wall.role === 'west')!
    layout = setWallLength(layout, wet.id, 108)
    layout = setWallLength(layout, entry.id, 66)

    expect(layout.walls.find((wall) => wall.role === 'north')?.lengthIn).toBe(108)
    expect(layout.walls.find((wall) => wall.role === 'south')?.lengthIn).toBe(108)
    expect(layout.walls.find((wall) => wall.role === 'west')?.lengthIn).toBe(66)
    expect(layout.walls.find((wall) => wall.role === 'east')?.lengthIn).toBe(66)

    const north = layout.walls.find((wall) => wall.role === 'north')!
    const east = layout.walls.find((wall) => wall.role === 'east')!
    const south = layout.walls.find((wall) => wall.role === 'south')!
    const west = layout.walls.find((wall) => wall.role === 'west')!
    expect(closeEnough(wallEndPoint(north, 'start'), wallEndPoint(west, 'start'))).toBe(true)
    expect(closeEnough(wallEndPoint(north, 'end'), wallEndPoint(east, 'start'))).toBe(true)
    expect(closeEnough(wallEndPoint(east, 'end'), wallEndPoint(south, 'end'))).toBe(true)
    expect(closeEnough(wallEndPoint(west, 'end'), wallEndPoint(south, 'start'))).toBe(true)
  })
})
