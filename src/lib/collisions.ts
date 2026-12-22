import { getSku } from './catalog'
import { formatInches, snapInches } from './inches'
import {
  computeWalkways,
  cornerEndForItem,
  cornerFootprint,
  cornerReserveOnWall,
  hoodClearance,
  islandItemPlanRect,
  isTallPlanBlocker,
  itemFootprint,
  itemOccupiesRun,
  itemVerticalSpan,
  openingVerticalSpan,
  overlaps,
  verticalOverlap,
} from './geometry'
import type { Layout, LayoutWarning, PlacedItem, Wall } from './types'

const CORNER_OVERLAP_TOLERANCE_IN = 0.25

type PlanPoint = { x: number; y: number }

interface WorldPiece {
  item: PlacedItem
  wallId: string
  wallName: string
  polygons: PlanPoint[][]
}

function warn(
  severity: LayoutWarning['severity'],
  message: string,
  wallId?: string,
  itemId?: string,
): LayoutWarning {
  return { id: `${severity}-${wallId ?? 'room'}-${itemId ?? message}`, severity, wallId, itemId, message }
}

function runItems(wall: Wall, run: 'lower' | 'upper'): PlacedItem[] {
  return wall.items.filter((item) => itemOccupiesRun(item, run))
}

function occupiesCrossRun(item: PlacedItem, run: 'lower' | 'upper'): boolean {
  if (isTallPlanBlocker(item)) return true
  return itemOccupiesRun(item, run)
}

function signedArea(points: PlanPoint[]): number {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    area += a.x * b.y - b.x * a.y
  }
  return area / 2
}

function ensureCcw(points: PlanPoint[]): PlanPoint[] {
  return signedArea(points) < 0 ? [...points].reverse() : points
}

function lineIntersection(a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint): PlanPoint {
  const dx1 = b.x - a.x
  const dy1 = b.y - a.y
  const dx2 = d.x - c.x
  const dy2 = d.y - c.y
  const denom = dx1 * dy2 - dy1 * dx2
  if (Math.abs(denom) < 1e-9) return { x: b.x, y: b.y }
  const t = ((c.x - a.x) * dy2 - (c.y - a.y) * dx2) / denom
  return { x: a.x + t * dx1, y: a.y + t * dy1 }
}

function clipPolygon(subject: PlanPoint[], clip: PlanPoint[]): PlanPoint[] {
  const clipPoly = ensureCcw(clip)
  let output = subject
  for (let i = 0; i < clipPoly.length; i++) {
    const a = clipPoly[i]
    const b = clipPoly[(i + 1) % clipPoly.length]
    const input = output
    output = []
    if (input.length === 0) break
    for (let j = 0; j < input.length; j++) {
      const current = input[j]
      const prev = input[(j + input.length - 1) % input.length]
      const currentInside = (b.x - a.x) * (current.y - a.y) - (b.y - a.y) * (current.x - a.x) >= -1e-7
      const prevInside = (b.x - a.x) * (prev.y - a.y) - (b.y - a.y) * (prev.x - a.x) >= -1e-7
      if (currentInside) {
        if (!prevInside) output.push(lineIntersection(prev, current, a, b))
        output.push(current)
      } else if (prevInside) {
        output.push(lineIntersection(prev, current, a, b))
      }
    }
  }
  return output
}

function polygonOverlap(a: PlanPoint[], b: PlanPoint[]): { widthIn: number; heightIn: number } | null {
  if (a.length < 3 || b.length < 3) return null
  const clipped = clipPolygon(a, b)
  if (clipped.length < 3) return null
  const xs = clipped.map((point) => point.x)
  const ys = clipped.map((point) => point.y)
  const widthIn = snapInches(Math.max(...xs) - Math.min(...xs))
  const heightIn = snapInches(Math.max(...ys) - Math.min(...ys))
  if (widthIn > CORNER_OVERLAP_TOLERANCE_IN && heightIn > CORNER_OVERLAP_TOLERANCE_IN) {
    return { widthIn, heightIn }
  }
  return null
}

function wallItemPolygons(layout: Layout, wall: Wall, item: PlacedItem): PlanPoint[][] {
  const sku = getSku(item.sku)
  if (sku?.isCorner) {
    const footprint = cornerFootprint(wall, item, layout)
    if (!footprint) return []
    if (footprint.points.length !== 6) return [footprint.points]
    const depth = footprint.depthIn
    const end = cornerEndForItem(wall, item)
    if (!end) return [footprint.points]
    const origin = end === 'start'
      ? { x: wall.originX, y: wall.originY }
      : { x: wall.originX + wall.dirX * wall.lengthIn, y: wall.originY + wall.dirY * wall.lengthIn }
    const wallSign = end === 'start' ? 1 : -1
    const along = item.widthIn
    const adj = sku.cornerAlongAdjacentIn ?? along
    const linkWall = layout.walls.find((other) => {
      const start = { x: other.originX, y: other.originY }
      const finish = { x: other.originX + other.dirX * other.lengthIn, y: other.originY + other.dirY * other.lengthIn }
      return Math.hypot(start.x - origin.x, start.y - origin.y) <= 0.51 || Math.hypot(finish.x - origin.x, finish.y - origin.y) <= 0.51
    })
    if (!linkWall || linkWall.id === wall.id) return [footprint.points]
    const otherStart = { x: linkWall.originX, y: linkWall.originY }
    const otherEnd = Math.hypot(otherStart.x - origin.x, otherStart.y - origin.y) <= 0.51 ? 'start' : 'end'
    const otherSign = otherEnd === 'start' ? 1 : -1
    const hostRect = [
      origin,
      { x: origin.x + wall.dirX * wallSign * along, y: origin.y + wall.dirY * wallSign * along },
      {
        x: origin.x + wall.dirX * wallSign * along + wall.inwardX * depth,
        y: origin.y + wall.dirY * wallSign * along + wall.inwardY * depth,
      },
      { x: origin.x + wall.inwardX * depth, y: origin.y + wall.inwardY * depth },
    ]
    const adjRect = [
      origin,
      { x: origin.x + linkWall.dirX * otherSign * adj, y: origin.y + linkWall.dirY * otherSign * adj },
      {
        x: origin.x + linkWall.dirX * otherSign * adj + linkWall.inwardX * depth,
        y: origin.y + linkWall.dirY * otherSign * adj + linkWall.inwardY * depth,
      },
      { x: origin.x + linkWall.inwardX * depth, y: origin.y + linkWall.inwardY * depth },
    ]
    return [hostRect, adjRect]
  }
  const footprint = itemFootprint(wall, item, false)
  return [footprint.points]
}

function islandItemPolygons(layout: Layout, item: PlacedItem): PlanPoint[][] {
  if (!layout.island?.enabled) return []
  const rect = islandItemPlanRect(layout.island, item.offsetIn, item.widthIn, item.depthIn || layout.island.depthIn)
  return [[
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.w, y: rect.y },
    { x: rect.x + rect.w, y: rect.y + rect.h },
    { x: rect.x, y: rect.y + rect.h },
  ]]
}

function bestOverlap(a: PlanPoint[][], b: PlanPoint[][]): { widthIn: number; heightIn: number } | null {
  let best: { widthIn: number; heightIn: number } | null = null
  for (const left of a) {
    for (const right of b) {
      const hit = polygonOverlap(left, right)
      if (!hit) continue
      if (!best || hit.widthIn * hit.heightIn > best.widthIn * best.heightIn) best = hit
    }
  }
  return best
}

function crossRunWarnings(layout: Layout): LayoutWarning[] {
  const warnings: LayoutWarning[] = []
  for (const run of ['lower', 'upper'] as const) {
    const pieces: WorldPiece[] = []
    for (const wall of layout.walls) {
      for (const item of wall.items) {
        if (!occupiesCrossRun(item, run)) continue
        pieces.push({
          item,
          wallId: wall.id,
          wallName: wall.name,
          polygons: wallItemPolygons(layout, wall, item),
        })
      }
    }
    if (run === 'lower' && layout.island?.enabled) {
      for (const item of layout.island.items) {
        pieces.push({
          item,
          wallId: 'island',
          wallName: layout.island.name || 'Island',
          polygons: islandItemPolygons(layout, item),
        })
      }
    }
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const a = pieces[i]
        const b = pieces[j]
        if (a.wallId === b.wallId) continue
        const hit = bestOverlap(a.polygons, b.polygons)
        if (!hit) continue
        warnings.push(
          warn(
            'warn',
            `Corner overlap (${run}): ${a.item.sku} on ${a.wallName} overlaps ${b.item.sku} on ${b.wallName} (${formatInches(hit.widthIn)} × ${formatInches(hit.heightIn)})`,
            a.wallId,
            a.item.id,
          ),
        )
      }
    }
  }
  return warnings
}

export function collectWarnings(layout: Layout): LayoutWarning[] {
  const warnings: LayoutWarning[] = []

  for (const wall of layout.walls) {
    for (const run of ['lower', 'upper'] as const) {
      const items = runItems(wall, run)
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (overlaps(items[i], items[j])) {
            warnings.push(
              warn(
                'error',
                `${wall.name}: ${items[i].sku} overlaps ${items[j].sku} on the ${run} run`,
                wall.id,
                items[i].id,
              ),
            )
          }
        }
        const item = items[i]
        if (item.offsetIn < -0.01 || item.offsetIn + item.widthIn > wall.lengthIn + 0.01) {
          warnings.push(warn('error', `${wall.name}: ${item.sku} extends past the wall ends`, wall.id, item.id))
        }
      }

      const reserve = cornerReserveOnWall(layout, wall, run)
      for (const item of items) {
        const sku = getSku(item.sku)
        if (sku?.isCorner) continue
        if (reserve.startIn > 0 && item.offsetIn < reserve.startIn - 0.01) {
          warnings.push(
            warn(
              'error',
              `${wall.name}: ${item.sku} hits the ${formatInches(reserve.startIn)} corner reserve at the start`,
              wall.id,
              item.id,
            ),
          )
        }
        if (reserve.endIn > 0 && item.offsetIn + item.widthIn > wall.lengthIn - reserve.endIn + 0.01) {
          warnings.push(
            warn(
              'error',
              `${wall.name}: ${item.sku} hits the ${formatInches(reserve.endIn)} corner reserve at the end`,
              wall.id,
              item.id,
            ),
          )
        }
      }
    }

    const talls = wall.items.filter((item) => {
      const sku = getSku(item.sku)
      return sku?.placement === 'both' || item.sku === 'FRIDGE36' || item.sku.startsWith('REP')
    })
    for (const tall of talls) {
      for (const other of wall.items) {
        if (other.id === tall.id) continue
        if (!overlaps(tall, other)) continue
        const tallSpan = itemVerticalSpan(tall, layout.room)
        const otherSpan = itemVerticalSpan(other, layout.room)
        if (!verticalOverlap(tallSpan.bottom, tallSpan.top, otherSpan.bottom, otherSpan.top)) continue
        warnings.push(
          warn('error', `${wall.name}: tall ${tall.sku} collides with ${other.sku}`, wall.id, tall.id),
        )
      }
    }

    for (const opening of wall.openings) {
      const openingSpan = openingVerticalSpan(opening)
      for (const item of wall.items) {
        if (!overlaps(item, opening)) continue
        const cab = itemVerticalSpan(item, layout.room)
        if (!verticalOverlap(cab.bottom, cab.top, openingSpan.bottom, openingSpan.top)) continue
        const noun = opening.kind === 'door' ? 'door' : 'window'
        warnings.push(
          warn(
            'error',
            `${wall.name}: ${item.sku} hits ${noun} at ${formatInches(opening.offsetIn)}`,
            wall.id,
            item.id,
          ),
        )
      }
    }

    const hood = hoodClearance(wall, layout.room)
    if (hood && hood.clearanceIn < hood.requiredIn) {
      warnings.push(
        warn(
          'warn',
          `${wall.name}: ${hood.hood.sku} clearance is ${formatInches(hood.clearanceIn)} (need ${formatInches(hood.requiredIn)} above range)`,
          wall.id,
          hood.hood.id,
        ),
      )
    } else if (wall.items.some((i) => i.sku === 'RANGE30') && !hood) {
      warnings.push(warn('info', `${wall.name}: range has no OTR microwave or hood above it`, wall.id))
    }

    for (const item of wall.items) {
      const sku = getSku(item.sku)
      if (!sku?.isCorner) continue
      const end = cornerEndForItem(wall, item)
      if (!end) {
        warnings.push(warn('warn', `${wall.name}: corner ${item.sku} should sit at a wall end`, wall.id, item.id))
      }
    }
  }

  if (layout.island?.enabled) {
    const island = layout.island
    for (let i = 0; i < island.items.length; i++) {
      const item = island.items[i]
      if (item.offsetIn < -0.01 || item.offsetIn + item.widthIn > island.widthIn + 0.01) {
        warnings.push(warn('error', `Island: ${item.sku} extends past the island end`, 'island', item.id))
      }
      for (let j = i + 1; j < island.items.length; j++) {
        if (overlaps(item, island.items[j])) {
          warnings.push(warn('error', `Island: ${item.sku} overlaps ${island.items[j].sku}`, 'island', item.id))
        }
      }
    }
  }

  warnings.push(...crossRunWarnings(layout))

  const bath = layout.preset === 'bath-vanity'
  for (const walk of computeWalkways(layout)) {
    if (walk.status === 'tight') {
      warnings.push(warn('error', `${walk.label} walkway is ${formatInches(walk.clearanceIn)} (${bath ? 'tight under 21"' : 'tight under 36"'})`))
    } else if (walk.status === 'standard-tight') {
      warnings.push(warn('warn', `${walk.label} walkway is ${formatInches(walk.clearanceIn)} (${bath ? 'standard bathroom clearance is 24"' : 'standard work aisle is 42"'})`))
    }
  }

  return warnings
}
