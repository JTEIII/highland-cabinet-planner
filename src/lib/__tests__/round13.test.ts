import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CATALOG_SKU_COUNT, HIGHLAND_CATALOG } from '../catalog'
import { collectWarnings } from '../collisions'
import {
  FILLER_CALLOUT_FILL,
  FILLER_CALLOUT_FONT,
  FILLER_CALLOUT_TEXT,
  FILLER_FILL,
  FILLER_HATCH,
  FILLER_HATCH_OPACITY,
  FILLER_STROKE,
  FILLER_STROKE_WIDTH,
  clampPlanFillerBadgeAlongWall,
  fillerCalloutLabel,
  fillerCalloutSize,
  fillerStrokeWidth,
  fillerVisualDepthIn,
  placeElevationFillerCallout,
  planFillerBadgeHalfExtent,
  separatePlanFillerBadgeAlongs,
} from '../fillerStyle'
import { buildBom } from '../bom'
import { islandItemFill } from '../planLabels'
import { createSampleLShape } from '../sample'
import type { PlacedItem } from '../types'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function filler(partial: Partial<PlacedItem> & Pick<PlacedItem, 'widthIn'>): PlacedItem {
  return {
    id: 'filler',
    sku: 'CUT-WF330',
    run: 'lower',
    offsetIn: 0,
    heightIn: 30,
    depthIn: 0.75,
    stockSku: 'WF330',
    cutWidthIn: partial.widthIn,
    label: `F ${partial.widthIn}"`,
    ...partial,
  }
}

describe('filler hatch styling and callouts', () => {
  it('uses a high-contrast amber hatch and formats callout labels', () => {
    expect(FILLER_FILL).toBe('#f4b860')
    expect(FILLER_HATCH).toBe('#9a3412')
    expect(FILLER_STROKE).toBe('#9a3412')
    expect(FILLER_STROKE_WIDTH).toBeGreaterThanOrEqual(1.1)
    expect(FILLER_STROKE_WIDTH).toBeLessThanOrEqual(1.3)
    expect(FILLER_HATCH_OPACITY).toBeGreaterThanOrEqual(0.35)
    expect(FILLER_HATCH_OPACITY).toBeLessThanOrEqual(0.45)
    expect(FILLER_CALLOUT_FILL).toBe('#fff8eb')
    expect(FILLER_CALLOUT_TEXT).toBe('#7c2d12')
    expect(FILLER_CALLOUT_FONT).toBeGreaterThanOrEqual(3.8)
    expect(FILLER_CALLOUT_FONT).toBeLessThanOrEqual(4.2)
    expect(fillerCalloutLabel(filler({ widthIn: 1 }))).toBe('F 1"')
    expect(fillerCalloutLabel(filler({ widthIn: 1.5 }))).toBe('F 1.5"')
    expect(fillerCalloutLabel(filler({ widthIn: 4.5 }))).toBe('F 4.5"')
    expect(islandItemFill(filler({ widthIn: 1 }))).toBe('#f4b860')
    expect(fillerStrokeWidth(6)).toBe(FILLER_STROKE_WIDTH)
    expect(fillerStrokeWidth(1)).toBeLessThan(1)
  })

  it('moves elevation filler callouts off windows and neighboring pills', () => {
    const windowBox = { x: 75, y: 30, w: 30, h: 36 }
    const first = placeElevationFillerCallout({
      leaderX: 72.75,
      preferredY: 59,
      label: 'F 1.5"',
      viewWidth: 186,
      minY: 55,
      maxY: 71,
      obstacles: [windowBox],
    })
    const firstSize = fillerCalloutSize('F 1.5"')
    expect(first.x + firstSize.w / 2).toBeLessThanOrEqual(windowBox.x)
    expect(Math.abs(first.x - 72.75)).toBeLessThan(firstSize.w)
    const second = placeElevationFillerCallout({
      leaderX: 38.25,
      preferredY: 63,
      label: 'F 4.5"',
      viewWidth: 186,
      minY: 55,
      maxY: 71,
      obstacles: [{ x: first.x - firstSize.w / 2, y: first.y - firstSize.h / 2, w: firstSize.w, h: firstSize.h }],
    })
    const secondSize = fillerCalloutSize('F 4.5"')
    const separated =
      Math.abs(second.x - first.x) >= (firstSize.w + secondSize.w) / 2 ||
      Math.abs(second.y - first.y) >= (firstSize.h + secondSize.h) / 2
    expect(separated).toBe(true)
  })

  it('nudges corner filler badges inward from both wall ends and keeps nearby badges apart', () => {
    const startLabel = 'F 1.5"'
    const endLabel = 'F 1"'
    const horizontalHalf = planFillerBadgeHalfExtent(startLabel, 1, 0)
    const verticalHalf = planFillerBadgeHalfExtent(endLabel, 0, 1)
    expect(horizontalHalf).toBe(fillerCalloutSize(startLabel).w / 2)
    expect(verticalHalf).toBe(fillerCalloutSize(endLabel).h / 2)

    const wallLength = 120
    const startAlong = clampPlanFillerBadgeAlongWall(0.75, wallLength, horizontalHalf)
    const endAlong = clampPlanFillerBadgeAlongWall(wallLength - 0.5, wallLength, verticalHalf)
    expect(startAlong).toBeGreaterThanOrEqual(horizontalHalf + 2)
    expect(startAlong).toBeGreaterThan(0.75)
    expect(endAlong).toBeLessThanOrEqual(wallLength - verticalHalf - 2)
    expect(endAlong).toBeLessThan(wallLength - 0.5)
    expect(clampPlanFillerBadgeAlongWall(48, wallLength, horizontalHalf)).toBe(48)

    const neighborLabel = 'F 1.5"'
    const neighborHalf = planFillerBadgeHalfExtent(neighborLabel, 1, 0)
    const spans = [
      {
        alongIn: clampPlanFillerBadgeAlongWall(0.75, wallLength, horizontalHalf),
        halfExtent: horizontalHalf,
        minAlong: horizontalHalf + 2,
        maxAlong: wallLength - horizontalHalf - 2,
      },
      {
        alongIn: clampPlanFillerBadgeAlongWall(37.5, wallLength, neighborHalf),
        halfExtent: neighborHalf,
        minAlong: neighborHalf + 2,
        maxAlong: wallLength - neighborHalf - 2,
      },
    ]
    const placed = separatePlanFillerBadgeAlongs(spans)
    expect(placed[0]).toBeGreaterThanOrEqual(horizontalHalf + 2)
    expect(placed[1]! - placed[0]!).toBeGreaterThanOrEqual(horizontalHalf + neighborHalf)
    expect(placed[1]).toBe(37.5)
  })

  it('draws wall and island fillers at full visual depth without changing stored depth', () => {
    const lower = filler({ widthIn: 1, run: 'lower', depthIn: 0.75 })
    const upper = filler({ widthIn: 4.5, run: 'upper', sku: 'CUT-WF342', stockSku: 'WF342', depthIn: 0.75 })
    expect(fillerVisualDepthIn(lower, false)).toBe(24)
    expect(fillerVisualDepthIn(upper, true)).toBe(12)
    expect(fillerVisualDepthIn(lower, false, 36)).toBe(24)
    expect(fillerVisualDepthIn(lower, false, 21)).toBe(21)
    expect(lower.depthIn).toBe(0.75)
    expect(upper.depthIn).toBe(0.75)

    const cabinet: PlacedItem = {
      id: 'base',
      sku: 'B30',
      run: 'lower',
      offsetIn: 0,
      widthIn: 30,
      heightIn: 34.5,
      depthIn: 24,
    }
    expect(fillerVisualDepthIn(cabinet, false)).toBe(24)
  })

  it('wires hatch patterns, callouts, and print color adjustment into the views', () => {
    const plan = readFileSync(join(root, 'src/components/PlanView.tsx'), 'utf8')
    const elevation = readFileSync(join(root, 'src/components/ElevationView.tsx'), 'utf8')
    const graphics = readFileSync(join(root, 'src/components/FillerGraphics.tsx'), 'utf8')
    const hatchId = readFileSync(join(root, 'src/components/useFillerHatchId.ts'), 'utf8')
    const css = readFileSync(join(root, 'src/index.css'), 'utf8')
    expect(hatchId).toContain('filler-hatch-')
    expect(graphics).toContain('FILLER_FILL')
    expect(graphics).toContain('FILLER_HATCH')
    expect(plan).toContain('fillerVisualDepthIn')
    expect(plan).toContain('FillerCallout')
    expect(plan).toContain('filler-callouts-layer')
    expect(plan).toContain('clampPlanFillerBadgeAlongWall')
    expect(plan).toContain('url(#${fillerHatchId})')
    expect(plan.indexOf('filler-callouts-layer')).toBeGreaterThan(plan.indexOf('plan-walk'))
    expect(elevation).toContain('FillerCallout')
    expect(elevation).toContain('box.w < 6')
    expect(elevation).toContain('fillerCalloutSize(fillerLabel).w > box.w')
    expect(elevation).toContain('placeElevationFillerCallout')
    expect(elevation).toContain('fillerStrokeWidth')
    expect(elevation).toContain('url(#${fillerHatchId})')
    expect(css).toContain('print-color-adjust: exact')
    expect(css).toContain('-webkit-print-color-adjust: exact')
  })

  it('leaves sample BOM, collisions, and the 205 SKU catalog unchanged', () => {
    const sample = createSampleLShape()
    expect(collectWarnings(sample).some((warning) => warning.message.startsWith('Corner overlap'))).toBe(false)
    expect(buildBom(sample).some((row) => row.sku === 'B30')).toBe(true)
    expect(buildBom(sample).some((row) => row.sku === 'WF642')).toBe(true)
    expect(HIGHLAND_CATALOG).toHaveLength(205)
    expect(CATALOG_SKU_COUNT).toBe(205)
  })
})
