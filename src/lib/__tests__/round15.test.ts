import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CATALOG_SKU_COUNT, HIGHLAND_CATALOG, getSku } from '../catalog'
import {
  ELEVATION_PAD_X,
  elevationMirrored,
  elevationOffsetFromSvgX,
  elevationTickVisualX,
  elevationVisualX,
} from '../elevationLayout'
import { elevationBoxes, hoodOffsetOverRange, hoodPlanLabel, hoodSideGaps, islandAsWall, itemVerticalSpan } from '../geometry'
import { placeSku } from '../layout'
import { planPrintOrientation, printElevationWalls, wallElevationHasContent } from '../printLayout'
import { createLayoutFromPreset, setWallLength } from '../rooms'
import { decodeLayoutFromUrlOrToken, encodeLayoutToHash } from '../shareLink'
import type { Layout, WallRole } from '../types'

function wallByRole(layout: Layout, role: WallRole) {
  const wall = layout.walls.find((row) => row.role === role)
  if (!wall) throw new Error(`missing ${role}`)
  return wall
}

describe('inside-facing elevation order and drag round-trip', () => {
  it('mirrors west and south elevations so left-to-right matches standing inside the room', () => {
    const layout = createLayoutFromPreset('bath-vanity', 'Mirror room')
    const cases: { role: WallRole; mirrored: boolean }[] = [
      { role: 'north', mirrored: false },
      { role: 'east', mirrored: false },
      { role: 'south', mirrored: true },
      { role: 'west', mirrored: true },
    ]
    for (const row of cases) {
      const wall = wallByRole(layout, row.role)
      expect(elevationMirrored(wall)).toBe(row.mirrored)
      const near = elevationVisualX(wall, 0, 30)
      const far = elevationVisualX(wall, wall.lengthIn - 30, 30)
      if (row.mirrored) {
        expect(far).toBeLessThan(near)
        expect(elevationTickVisualX(0, wall.lengthIn, true)).toBe(ELEVATION_PAD_X + wall.lengthIn)
        expect(elevationTickVisualX(wall.lengthIn, wall.lengthIn, true)).toBe(ELEVATION_PAD_X)
      } else {
        expect(near).toBeLessThan(far)
        expect(elevationTickVisualX(0, wall.lengthIn, false)).toBe(ELEVATION_PAD_X)
      }
      const offsetIn = 24
      const widthIn = 30
      const svgX = ELEVATION_PAD_X + elevationVisualX(wall, offsetIn, widthIn) + widthIn / 2
      expect(elevationOffsetFromSvgX(svgX, widthIn, wall)).toBeCloseTo(offsetIn, 6)
      const leftDrop = elevationOffsetFromSvgX(ELEVATION_PAD_X + 20, 30, wall)
      const rightDrop = elevationOffsetFromSvgX(ELEVATION_PAD_X + wall.lengthIn - 20, 30, wall)
      if (row.mirrored) expect(leftDrop).toBeGreaterThan(rightDrop)
      else expect(leftDrop).toBeLessThan(rightDrop)
    }
    expect(elevationMirrored(islandAsWall({
      enabled: true,
      name: 'Island',
      xIn: 48,
      yIn: 72,
      widthIn: 72,
      depthIn: 36,
      items: [],
    }))).toBe(false)
  })

  it('keeps stored offsets unchanged when a mirrored layout is shared', () => {
    let layout = createLayoutFromPreset('l-shape', 'Share mirror')
    const west = wallByRole(layout, 'west')
    layout = placeSku(layout, west.id, 'B24', 'lower', 36)
    const hash = encodeLayoutToHash(layout)
    const decoded = decodeLayoutFromUrlOrToken(hash)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const decodedWest = decoded.layout.walls.find((wall) => wall.role === 'west')
    expect(decodedWest?.items.find((item) => item.sku === 'B24')?.offsetIn).toBe(36)
  })
})

describe('hoods, knee drawers, and crew print helpers', () => {
  it('adds HOOD36 beside HOOD30 and reports 3 inch side gaps plus the upper-plan label', () => {
    expect(getSku('HOOD36')).toMatchObject({ widthIn: 36, heightIn: 24, isAppliance: true, placement: 'upper' })
    expect(getSku('HOOD30')?.widthIn).toBe(30)
    expect(hoodPlanLabel('HOOD36')).toBe('36" HOOD')
    expect(hoodPlanLabel('HOOD30')).toBe('30" HOOD')
    let layout = createLayoutFromPreset('single-wall', 'Hood kitchen')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'HOOD36', 'upper', 42)
    layout = placeSku(layout, wallId, 'W1542', 'upper', 24)
    layout = placeSku(layout, wallId, 'W1542', 'upper', 81)
    const wall = layout.walls[0]
    const hood = wall.items.find((item) => item.sku === 'HOOD36')!
    expect(hoodSideGaps(wall, hood).map((gap) => gap.gapIn)).toEqual([3, 3])
    const decoded = decodeLayoutFromUrlOrToken(encodeLayoutToHash(layout))
    expect(decoded.ok).toBe(true)
    if (decoded.ok) {
      expect(decoded.layout.walls[0].items.some((item) => item.sku === 'HOOD36' && item.offsetIn === 42)).toBe(true)
    }
    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(CATALOG_SKU_COUNT).toBe(205)
  })

  it('centers HOOD36 over a RANGE30 at 45 inches', () => {
    let layout = createLayoutFromPreset('single-wall', 'Hood center')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'RANGE30', 'lower', 45)
    expect(hoodOffsetOverRange(layout.walls[0], 36)).toBe(42)
    layout = placeSku(layout, wallId, 'W1542', 'upper', 42)
    expect(hoodOffsetOverRange(layout.walls[0], 36)).toBeNull()
  })

  it('draws KD30 flush with the vanity top and leaves the kneehole open', () => {
    let layout = createLayoutFromPreset('bath-vanity', 'Vanity')
    const wallId = layout.walls[0].id
    layout = placeSku(layout, wallId, 'KD30', 'lower', 12)
    const item = layout.walls[0].items.find((row) => row.sku === 'KD30')!
    expect(item.heightIn).toBe(7.5)
    const span = itemVerticalSpan(item, layout.room)
    expect(span.bottom).toBe(27)
    expect(span.top).toBe(34.5)
    const box = elevationBoxes(layout.walls[0], layout.room).find((row) => row.item.id === item.id)
    expect(box?.h).toBe(7.5)
    expect(layout.room.ceilingHeightIn - (box?.y ?? 0)).toBe(34.5)
  })

  it('chooses portrait pages for tall plans and skips empty elevations by default', () => {
    let tall = createLayoutFromPreset('l-shape', 'Tall room')
    const north = wallByRole(tall, 'north')
    const west = wallByRole(tall, 'west')
    tall = setWallLength(tall, north.id, 109)
    tall = setWallLength(tall, west.id, 255.5)
    expect(planPrintOrientation(tall)).toBe('portrait')

    const wide = createLayoutFromPreset('single-wall', 'Wide room')
    expect(planPrintOrientation(wide)).toBe('landscape')

    const empty = createLayoutFromPreset('l-shape', 'Empty walls')
    expect(empty.walls.every((wall) => !wallElevationHasContent(wall))).toBe(true)
    expect(printElevationWalls(empty.walls, true)).toHaveLength(0)
    expect(printElevationWalls(empty.walls, false)).toHaveLength(empty.walls.length)

    let filled = placeSku(empty, empty.walls[0].id, 'B30', 'lower', 12)
    expect(printElevationWalls(filled.walls, true).map((wall) => wall.id)).toEqual([filled.walls[0].id])
  })

  it('prints crew B&W strokes and fills for every SVG shape, including sink, tub, and toilet outlines', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../index.css'), 'utf8')
    const printBlock = css.slice(css.indexOf('@media print'))
    expect(printBlock).toContain('.print-sheet.crew-bw svg :is(rect, polygon, line, ellipse, circle, path, polyline)[stroke]:not([stroke="none"])')
    expect(printBlock).toContain('stroke: #000 !important')
    expect(printBlock).toContain('.print-sheet.crew-bw svg :is(rect, polygon, ellipse, circle, path, polyline)[fill^="#"]')
    expect(printBlock).toContain('fill: #fff !important')
    expect(printBlock).toContain('.print-sheet.crew-bw svg pattern line')
    expect(printBlock).toContain('--line: #000')
    expect(printBlock).toContain('--muted: #000')
    expect(printBlock).toContain('.print-sheet.crew-bw th')
    expect(printBlock).toContain('border-color: #000 !important')
    expect(printBlock).toContain('.print-sheet.crew-bw .muted')
  })
})
