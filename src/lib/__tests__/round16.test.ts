import { describe, expect, it } from 'vitest'
import { getSku } from '../catalog'
import { decodeDarrylLayout, encodeDarrylLayout, normalizeDarrylLayout } from '../darryl'
import { elevationMirrored } from '../elevationLayout'
import {
  doorSwingGeometry,
  findCornerLinks,
  offsetAlongWall,
  planBounds,
  wallPoint,
} from '../geometry'
import {
  applyPolygonToLayout,
  pointInPolygon,
  POLYGON_SELF_INTERSECT_MESSAGE,
  POLYGON_STARTERS,
  polygonValidationError,
  wallsFromPolygon,
} from '../polygon'
import { addPolygonCorner, createLayoutFromPreset, removePolygonCorner, updatePolygonCorner } from '../rooms'
import { createSampleLShape } from '../sample'
import {
  decodeLayoutFromUrlOrToken,
  decodeProjectFromUrlOrToken,
  encodeLayoutToHash,
  encodeProjectToHash,
} from '../shareLink'
import { migrateLayoutToProject } from '../project'
import type { Layout, Opening, PlanVertex, PlacedItem } from '../types'
import { validateLayout } from '../validateLayout'

const ANGLED_BATH_CCW: PlanVertex[] = [
  { x: 0, y: 0 },
  { x: 108, y: 0 },
  { x: 108, y: 60 },
  { x: 84, y: 84 },
  { x: 0, y: 84 },
  { x: 0, y: 36 },
]

const ANGLED_BATH_CW: PlanVertex[] = [...ANGLED_BATH_CCW].reverse()

function item(partial: Omit<PlacedItem, 'id'>): PlacedItem {
  return { ...partial, id: `item-${partial.sku}-${partial.offsetIn}` }
}

function opening(partial: Omit<Opening, 'id'>): Opening {
  return { ...partial, id: `open-${partial.kind}-${partial.offsetIn}` }
}

function skuItem(sku: string, offsetIn: number, run: PlacedItem['run'] = 'lower'): PlacedItem {
  const catalog = getSku(sku)
  if (!catalog) throw new Error(`missing ${sku}`)
  return item({
    sku,
    run,
    offsetIn,
    widthIn: catalog.widthIn ?? 24,
    heightIn: catalog.heightIn ?? 34.5,
    depthIn: catalog.depthIn ?? 24,
  })
}

function angledBathLayout(vertices: PlanVertex[] = ANGLED_BATH_CCW): Layout {
  const base = applyPolygonToLayout(createLayoutFromPreset('custom', 'Angled Bath'), vertices)
  const walls = base.walls.map((wall, index) => {
    if (index === 0) {
      return {
        ...wall,
        name: 'Vanity Wall',
        items: [skuItem('VSB30', 12)],
        openings: [opening({ kind: 'door', offsetIn: 60, widthIn: 32, heightIn: 80, sillIn: 0, swing: 'in', hinge: 'start' })],
      }
    }
    if (index === 1) {
      return {
        ...wall,
        name: 'Tub Wall',
        items: [skuItem('B24', 12)],
      }
    }
    if (index === 2) {
      return {
        ...wall,
        name: 'Angled Wall',
        items: [skuItem('B24', 4)],
      }
    }
    if (index === 4) {
      return {
        ...wall,
        name: 'Entry Wall',
        openings: [opening({ kind: 'door', offsetIn: 8, widthIn: 30, heightIn: 80, sillIn: 0, swing: 'out', hinge: 'end' })],
      }
    }
    return { ...wall, name: wall.name }
  })
  return { ...base, walls }
}

function snapshotRoom(layout: Layout) {
  return {
    name: layout.name,
    preset: layout.preset,
    polygon: layout.polygon,
    walls: layout.walls.map((wall) => ({
      name: wall.name,
      lengthIn: wall.lengthIn,
      role: wall.role,
      originX: wall.originX,
      originY: wall.originY,
      dirX: wall.dirX,
      dirY: wall.dirY,
      inwardX: wall.inwardX,
      inwardY: wall.inwardY,
      items: wall.items.map((row) => ({ sku: row.sku, offsetIn: row.offsetIn, widthIn: row.widthIn })),
      openings: wall.openings.map((row) => ({
        kind: row.kind,
        offsetIn: row.offsetIn,
        widthIn: row.widthIn,
        swing: row.swing ?? 'none',
        hinge: row.hinge ?? 'start',
      })),
    })),
  }
}

describe('round 16 polygon rooms and door swings', () => {
  it('computes inward normals for clockwise and counter-clockwise angled bath polygons', () => {
    for (const vertices of [ANGLED_BATH_CCW, ANGLED_BATH_CW]) {
      const walls = wallsFromPolygon(vertices)
      expect(walls).toHaveLength(6)
      for (const wall of walls) {
        const inside = wallPoint(wall, wall.lengthIn / 2, 2)
        expect(pointInPolygon(inside, vertices)).toBe(true)
        const outside = wallPoint(wall, wall.lengthIn / 2, -2)
        expect(pointInPolygon(outside, vertices)).toBe(false)
      }
      const angled = walls.find((wall) => Math.abs(wall.dirX) > 0.2 && Math.abs(wall.dirY) > 0.2)
      expect(angled).toBeTruthy()
      expect(Math.hypot(angled!.dirX, angled!.dirY)).toBeCloseTo(1, 6)
    }
  })

  it('round-trips a 6-sided polygon room with door swings through v2 share links and darryl', () => {
    const layout = angledBathLayout()
    const checked = validateLayout(layout)
    expect(checked.ok).toBe(true)
    if (!checked.ok) return

    const project = migrateLayoutToProject(checked.layout, 'Angled Bath House')
    const hash = encodeProjectToHash(project)
    expect(hash.startsWith('#layout=v2.')).toBe(true)
    const decoded = decodeProjectFromUrlOrToken(hash)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(snapshotRoom(decoded.project.rooms[0])).toEqual(snapshotRoom(checked.layout))
    expect(decoded.project.rooms[0].walls.some((wall) => Math.abs(wall.dirX) > 0.2 && Math.abs(wall.dirY) > 0.2)).toBe(true)
    expect(decoded.project.rooms[0].walls[0].originY).toBe(0)
    expect(decoded.project.rooms[0].walls[2].originX).toBeCloseTo(layout.walls[2].originX, 5)

    const encoded = encodeDarrylLayout(project)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    expect(encoded.url).toContain('#layout=v2.')
    const darryl = decodeDarrylLayout(encoded.url)
    expect(darryl.ok).toBe(true)
    if (!darryl.ok) return
    expect(snapshotRoom(darryl.layout)).toEqual(snapshotRoom(checked.layout))

    const fromPolygon = normalizeDarrylLayout({
      name: 'Angled Bath',
      polygon: ANGLED_BATH_CCW,
      walls: layout.walls.map((wall) => ({
        name: wall.name,
        items: wall.items,
        openings: wall.openings.map((row) => ({
          kind: row.kind,
          offsetIn: row.offsetIn,
          widthIn: row.widthIn,
          heightIn: row.heightIn,
          sillIn: row.sillIn,
          swing: row.swing,
          hinge: row.hinge,
        })),
      })),
    })
    const polygonEncoded = encodeDarrylLayout(fromPolygon)
    expect(polygonEncoded.ok).toBe(true)
    if (!polygonEncoded.ok) return
    const polygonDecoded = decodeDarrylLayout(polygonEncoded.url)
    expect(polygonDecoded.ok).toBe(true)
    if (!polygonDecoded.ok) return
    expect(polygonDecoded.layout.walls).toHaveLength(6)
    expect(polygonDecoded.layout.walls[0].openings[0].swing).toBe('in')
    expect(polygonDecoded.layout.walls[4].openings[0].swing).toBe('out')
    expect(polygonDecoded.layout.walls[4].openings[0].hinge).toBe('end')
    expect(polygonDecoded.layout.walls[2].items[0].sku).toBe('B24')
  })

  it('decodes existing cardinal layouts and v1/v2 links without polygon or swing fields', () => {
    const sample = createSampleLShape()
    const v1 = encodeLayoutToHash(sample)
    expect(v1.startsWith('#layout=v1.')).toBe(true)
    const decodedV1 = decodeLayoutFromUrlOrToken(v1)
    expect(decodedV1.ok).toBe(true)
    if (!decodedV1.ok) return
    expect(decodedV1.layout.polygon).toBeUndefined()
    expect(decodedV1.layout.walls.map((wall) => wall.role)).toEqual(sample.walls.map((wall) => wall.role))
    expect(decodedV1.layout.walls[0].originX).toBe(sample.walls[0].originX)
    expect(decodedV1.layout.walls[0].dirX).toBe(sample.walls[0].dirX)
    expect(decodedV1.layout.walls.every((wall) => wall.openings.every((opening) => opening.swing == null))).toBe(true)

    const bath = createLayoutFromPreset('bath-vanity', 'Bath Vanity')
    const project = migrateLayoutToProject(bath, 'Bath House')
    const v2 = encodeProjectToHash(project)
    const decodedV2 = decodeProjectFromUrlOrToken(v2)
    expect(decodedV2.ok).toBe(true)
    if (!decodedV2.ok) return
    const room = decodedV2.project.rooms[0]
    expect(room.polygon).toBeUndefined()
    expect(room.walls.map((wall) => ({ role: wall.role, originX: wall.originX, originY: wall.originY, dirX: wall.dirX, dirY: wall.dirY }))).toEqual(
      bath.walls.map((wall) => ({ role: wall.role, originX: wall.originX, originY: wall.originY, dirX: wall.dirX, dirY: wall.dirY })),
    )

    const lShape = createLayoutFromPreset('l-shape', 'L Room')
    expect(lShape.walls.find((wall) => wall.role === 'west')?.inwardX).toBe(1)
    expect(findCornerLinks(lShape.walls).length).toBeGreaterThan(0)
    expect(POLYGON_STARTERS.map((row) => row.id)).toEqual(['rectangle', 'l-cut', 'angled-corner'])
  })

  it('projects drag movement onto a 45 degree wall', () => {
    const wall = wallsFromPolygon([
      { x: 0, y: 0 },
      { x: 48, y: 48 },
      { x: 0, y: 96 },
    ])[0]
    expect(wall.dirX).toBeCloseTo(Math.SQRT1_2, 6)
    expect(wall.dirY).toBeCloseTo(Math.SQRT1_2, 6)
    const start = offsetAlongWall(wall, 0, 0)
    const moved = offsetAlongWall(wall, 12 * Math.SQRT1_2, 12 * Math.SQRT1_2)
    expect(start).toBeCloseTo(0, 6)
    expect(moved).toBeCloseTo(12, 6)
    const sideways = offsetAlongWall(wall, -10, 10)
    expect(sideways).toBeCloseTo(0, 6)
  })

  it('includes outswing door arcs in plan bounds and keeps island elevations unmirrored', () => {
    const layout = angledBathLayout()
    const wall = layout.walls[4]
    const door = wall.openings[0]
    const swing = doorSwingGeometry(wall, door)
    expect(swing).toBeTruthy()
    if (!swing) return
    expect(swing.arcPath.startsWith('M ')).toBe(true)
    expect(swing.arcPath).toContain(' A ')
    const bounds = planBounds(layout)
    for (const point of swing.points) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.x)
      expect(point.y).toBeGreaterThanOrEqual(bounds.y)
      expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.w)
      expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.h)
    }
    const leafDx = swing.leafTip.x - swing.hinge.x
    const leafDy = swing.leafTip.y - swing.hinge.y
    expect(leafDx * wall.inwardX + leafDy * wall.inwardY).toBeLessThan(0)

    const island = createLayoutFromPreset('kitchen-island', 'Island Kitchen')
    expect(island.island).toBeTruthy()
    const angled = layout.walls[2]
    expect(angled.role).toBe('free')
    expect(elevationMirrored({ ...angled, id: 'island', role: 'free' })).toBe(false)
  })
})

function angledCornerWithCabinets(): Layout {
  const starter = POLYGON_STARTERS.find((row) => row.id === 'angled-corner')
  if (!starter) throw new Error('missing angled-corner starter')
  const base = applyPolygonToLayout(createLayoutFromPreset('custom', 'Angled Bath'), starter.vertices)
  const skus = ['B30', 'B18', 'B12', 'B24', 'B15', 'B21']
  return {
    ...base,
    walls: base.walls.map((wall, index) => ({
      ...wall,
      items: [skuItem(skus[index], 3)],
      openings: index === 3
        ? [opening({ kind: 'door', offsetIn: 12, widthIn: 30, heightIn: 80, sillIn: 0, swing: 'in', hinge: 'start' })]
        : [],
    })),
  }
}

function wallContents(layout: Layout) {
  return layout.walls.map((wall) => ({
    name: wall.name,
    originX: wall.originX,
    originY: wall.originY,
    endX: wall.originX + wall.dirX * wall.lengthIn,
    endY: wall.originY + wall.dirY * wall.lengthIn,
    skus: wall.items.map((item) => item.sku),
    openings: wall.openings.map((row) => ({ kind: row.kind, offsetIn: row.offsetIn, widthIn: row.widthIn })),
  }))
}

describe('round 16b polygon corner identity and validation', () => {
  it('keeps untouched wall cabinets and doors when a polygon corner is removed', () => {
    const layout = angledCornerWithCabinets()
    const before = wallContents(layout)
    const removed = removePolygonCorner(layout, 0)
    expect(removed.walls).toHaveLength(5)

    const untouched = before.slice(1, 5)
    for (const wall of untouched) {
      const kept = removed.walls.find((row) => Math.abs(row.originX - wall.originX) < 1e-3 && Math.abs(row.originY - wall.originY) < 1e-3)
      expect(kept).toBeTruthy()
      expect(kept?.items.map((item) => item.sku)).toEqual(wall.skus)
      expect(kept?.openings.map((row) => row.kind)).toEqual(wall.openings.map((row) => row.kind))
      expect(kept?.name).toBe(wall.name)
    }

    const merged = removed.walls.find((wall) => Math.abs(wall.originX - 0) < 1e-3 && Math.abs(wall.originY - 36) < 1e-3)
    expect(merged?.items).toEqual([])
    expect(merged?.openings).toEqual([])
    expect(removed.walls.some((wall) => wall.items.some((item) => item.sku === 'B30'))).toBe(false)
    expect(removed.walls.some((wall) => wall.items.some((item) => item.sku === 'B21'))).toBe(false)
    expect(removed.walls.find((wall) => wall.name === 'Wall D')?.items[0]?.sku).toBe('B24')
    expect(removed.walls.find((wall) => wall.name === 'Wall D')?.openings).toHaveLength(1)

    const removedSecond = removePolygonCorner(layout, 1)
    expect(removedSecond.walls.find((wall) => wall.name === 'Wall C')?.items[0]?.sku).toBe('B12')
    expect(removedSecond.walls.find((wall) => wall.name === 'Wall D')?.items[0]?.sku).toBe('B24')
    expect(removedSecond.walls.find((wall) => wall.name === 'Wall D')?.openings).toHaveLength(1)
    expect(removedSecond.walls.find((wall) => wall.name === 'Wall E')?.items[0]?.sku).toBe('B15')
    expect(removedSecond.walls.find((wall) => wall.name === 'Wall F')?.items[0]?.sku).toBe('B21')
    expect(removedSecond.walls.some((wall) => wall.items.some((item) => item.sku === 'B30' || item.sku === 'B18'))).toBe(false)
  })

  it('keeps untouched walls when a corner is added or moved', () => {
    const layout = angledCornerWithCabinets()
    const added = addPolygonCorner(layout)
    expect(added.walls).toHaveLength(7)
    for (const name of ['Wall A', 'Wall B', 'Wall C', 'Wall D', 'Wall E']) {
      const before = layout.walls.find((wall) => wall.name === name)
      const after = added.walls.find((wall) => wall.name === name)
      expect(after?.items.map((item) => item.sku)).toEqual(before?.items.map((item) => item.sku))
      expect(after?.openings).toEqual(before?.openings)
    }
    const splitStart = added.walls.find((wall) => wall.name === 'Wall F')
    const originalF = layout.walls.find((wall) => wall.name === 'Wall F')
    expect(splitStart?.id).toBe(originalF?.id)
    expect(splitStart?.originX).toBe(originalF?.originX)
    expect(splitStart?.originY).toBe(originalF?.originY)
    // The split half is 18", so the 21" cabinet on Wall F cannot stay on that edge.
    expect(splitStart?.items).toEqual([])
    expect(added.walls.find((wall) => wall.name === 'Wall G')?.items).toEqual([])
    expect(added.walls.some((wall) => wall.items.some((item) => item.sku === 'B21'))).toBe(false)

    const moved = updatePolygonCorner(layout, 2, { x: 112, y: 56 })
    for (const name of ['Wall A', 'Wall D', 'Wall E', 'Wall F']) {
      const before = layout.walls.find((wall) => wall.name === name)
      const after = moved.walls.find((wall) => wall.name === name)
      expect(after?.items.map((item) => item.sku)).toEqual(before?.items.map((item) => item.sku))
      expect(after?.openings.map((row) => row.id)).toEqual(before?.openings.map((row) => row.id))
    }
    expect(moved.walls.find((wall) => wall.name === 'Wall B')?.items[0]?.sku).toBe('B18')
    expect(moved.walls.find((wall) => wall.name === 'Wall C')?.items[0]?.sku).toBe('B12')
    expect(moved.walls.find((wall) => wall.name === 'Wall D')?.openings).toHaveLength(1)
  })

  it('rejects self-intersecting polygons and still accepts valid concave rooms', () => {
    expect(polygonValidationError([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 50, y: -20 },
      { x: 0, y: 100 },
    ])).toBe(POLYGON_SELF_INTERSECT_MESSAGE)

    expect(polygonValidationError([
      { x: 0, y: 0 },
      { x: 60, y: 40 },
      { x: 0, y: 40 },
      { x: 40, y: 0 },
    ])).toBe(POLYGON_SELF_INTERSECT_MESSAGE)
    expect(polygonValidationError([
      { x: 0, y: 0 },
      { x: 40, y: 40 },
      { x: 0, y: 40 },
      { x: 40, y: 0 },
    ])).toBeTruthy()
    expect(polygonValidationError([
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 20, y: 20 },
      { x: 40, y: 0 },
      { x: 0, y: 40 },
    ])).toMatch(/unique/)

    expect(polygonValidationError([
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 20, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ])).toBe(POLYGON_SELF_INTERSECT_MESSAGE)

    const lCut = POLYGON_STARTERS.find((row) => row.id === 'l-cut')!.vertices
    const angled = POLYGON_STARTERS.find((row) => row.id === 'angled-corner')!.vertices
    const bay: PlanVertex[] = [
      { x: 0, y: 0 },
      { x: 48, y: 0 },
      { x: 60, y: 18 },
      { x: 72, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 84 },
      { x: 0, y: 84 },
    ]
    for (const vertices of [lCut, [...lCut].reverse(), angled, [...angled].reverse(), bay, [...bay].reverse()]) {
      expect(polygonValidationError(vertices)).toBeNull()
    }
  })
})
