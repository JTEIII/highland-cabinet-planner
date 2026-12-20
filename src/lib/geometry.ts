import { getSku } from './catalog'
import { addInches, snapInches, subInches } from './inches'
import { upperBottomIn, upperTopIn } from './rooms'
import type {
  CatalogItem,
  Island,
  Layout,
  Opening,
  PlacedItem,
  RoomSettings,
  RunKind,
  RunMath,
  Walkway,
  Wall,
} from './types'

export interface CornerLink {
  wallId: string
  end: 'start' | 'end'
  otherWallId: string
  otherEnd: 'start' | 'end'
}

export interface PlanRect {
  x: number
  y: number
  w: number
  h: number
}

export interface Footprint {
  item: PlacedItem
  wallId: string
  points: { x: number; y: number }[]
  depthIn: number
  dashed: boolean
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by)
}

export function wallEndPoint(wall: Wall, end: 'start' | 'end'): { x: number; y: number } {
  if (end === 'start') return { x: wall.originX, y: wall.originY }
  return {
    x: wall.originX + wall.dirX * wall.lengthIn,
    y: wall.originY + wall.dirY * wall.lengthIn,
  }
}

export function findCornerLinks(walls: Wall[]): CornerLink[] {
  const links: CornerLink[] = []
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const a = walls[i]
      const b = walls[j]
      const ends: Array<'start' | 'end'> = ['start', 'end']
      for (const ae of ends) {
        for (const be of ends) {
          const pa = wallEndPoint(a, ae)
          const pb = wallEndPoint(b, be)
          if (dist(pa.x, pa.y, pb.x, pb.y) <= 0.51) {
            links.push({ wallId: a.id, end: ae, otherWallId: b.id, otherEnd: be })
            links.push({ wallId: b.id, end: be, otherWallId: a.id, otherEnd: ae })
          }
        }
      }
    }
  }
  return links
}

export function itemOccupiesRun(item: PlacedItem, run: RunKind): boolean {
  const sku = getSku(item.sku.startsWith('CUT-') ? item.stockSku ?? item.sku : item.sku)
  if (item.sku.startsWith('CUT-') || item.stockSku) {
    return item.run === run
  }
  if (!sku) return item.run === run
  if (sku.placement === 'both') return true
  if (sku.placement === 'none') return false
  return sku.placement === run
}

export function cornerEndForItem(wall: Wall, item: PlacedItem): 'start' | 'end' | null {
  const sku = getSku(item.sku)
  if (!sku?.isCorner) return null
  if (item.offsetIn <= 0.51) return 'start'
  if (item.offsetIn + item.widthIn >= wall.lengthIn - 0.51) return 'end'
  return null
}

export function cornerReserveOnWall(layout: Layout, wall: Wall, run: RunKind): { startIn: number; endIn: number } {
  const links = findCornerLinks(layout.walls)
  let startIn = 0
  let endIn = 0
  for (const link of links.filter((l) => l.wallId === wall.id)) {
    const other = layout.walls.find((w) => w.id === link.otherWallId)
    if (!other) continue
    for (const item of other.items) {
      if (!itemOccupiesRun(item, run)) continue
      const sku = getSku(item.sku)
      if (!sku?.isCorner || sku.cornerAlongAdjacentIn == null) continue
      const itemEnd = cornerEndForItem(other, item)
      if (itemEnd !== link.otherEnd) continue
      if (link.end === 'start') startIn = Math.max(startIn, sku.cornerAlongAdjacentIn)
      else endIn = Math.max(endIn, sku.cornerAlongAdjacentIn)
    }
  }
  return { startIn, endIn }
}

export function runMath(layout: Layout, wall: Wall, run: RunKind): RunMath {
  const reserve = cornerReserveOnWall(layout, wall, run)
  const usedItems = wall.items
    .filter((item) => itemOccupiesRun(item, run))
    .reduce((sum, item) => addInches(sum, item.widthIn), 0)
  const usedIn = addInches(usedItems, reserve.startIn, reserve.endIn)
  const remainingIn = subInches(wall.lengthIn, usedIn)
  return {
    wallLengthIn: wall.lengthIn,
    usedIn,
    remainingIn,
    over: remainingIn < -0.001,
  }
}

function openingSpans(wall: Wall, run: RunKind): { start: number; end: number }[] {
  return wall.openings
    .filter((op) => (run === 'upper' ? op.kind === 'window' : true))
    .map((op) => ({ start: op.offsetIn, end: op.offsetIn + op.widthIn }))
}

export function firstGapOffset(layout: Layout, wall: Wall, run: RunKind, widthIn: number): number {
  const reserve = cornerReserveOnWall(layout, wall, run)
  const occupied = [
    ...wall.items
      .filter((item) => itemOccupiesRun(item, run))
      .map((item) => ({ start: item.offsetIn, end: item.offsetIn + item.widthIn })),
    ...openingSpans(wall, run),
  ].sort((a, b) => a.start - b.start)
  let cursor = reserve.startIn
  const limit = wall.lengthIn - reserve.endIn
  for (const span of occupied) {
    if (span.start - cursor >= widthIn - 0.001) return snapInches(cursor)
    cursor = Math.max(cursor, span.end)
  }
  if (limit - cursor >= widthIn - 0.001) return snapInches(cursor)
  return snapInches(Math.max(reserve.startIn, Math.min(cursor, wall.lengthIn - widthIn)))
}

export function largestGap(layout: Layout, wall: Wall, run: RunKind): { offsetIn: number; widthIn: number } | null {
  const reserve = cornerReserveOnWall(layout, wall, run)
  const occupied = [
    ...wall.items
      .filter((item) => itemOccupiesRun(item, run))
      .map((item) => ({ start: item.offsetIn, end: item.offsetIn + item.widthIn })),
    ...openingSpans(wall, run),
  ].sort((a, b) => a.start - b.start)
  let cursor = reserve.startIn
  const limit = wall.lengthIn - reserve.endIn
  let best: { offsetIn: number; widthIn: number } | null = null
  const consider = (start: number, end: number) => {
    const width = snapInches(end - start)
    if (width > 0.001 && (!best || width > best.widthIn)) best = { offsetIn: snapInches(start), widthIn: width }
  }
  for (const span of occupied) {
    consider(cursor, Math.min(span.start, limit))
    cursor = Math.max(cursor, span.end)
  }
  consider(cursor, limit)
  return best
}

export function wallPoint(wall: Wall, offsetIn: number, depthIn: number): { x: number; y: number } {
  return {
    x: wall.originX + wall.dirX * offsetIn + wall.inwardX * depthIn,
    y: wall.originY + wall.dirY * offsetIn + wall.inwardY * depthIn,
  }
}

export function itemFootprint(wall: Wall, item: PlacedItem, dashed: boolean): Footprint {
  const d = item.depthIn || (dashed ? 12 : 24)
  const p1 = wallPoint(wall, item.offsetIn, 0)
  const p2 = wallPoint(wall, item.offsetIn + item.widthIn, 0)
  const p3 = wallPoint(wall, item.offsetIn + item.widthIn, d)
  const p4 = wallPoint(wall, item.offsetIn, d)
  return { item, wallId: wall.id, points: [p1, p2, p3, p4], depthIn: d, dashed }
}

export function cornerFootprint(wall: Wall, item: PlacedItem, layout: Layout): Footprint | null {
  const sku = getSku(item.sku)
  if (!sku?.isCorner) return null
  const end = cornerEndForItem(wall, item)
  const along = item.widthIn
  const adj = sku.cornerAlongAdjacentIn ?? along
  const depth = item.depthIn || 24
  if (!end) return itemFootprint(wall, item, sku.placement === 'upper')
  const link = findCornerLinks(layout.walls).find((l) => l.wallId === wall.id && l.end === end)
  const other = link ? layout.walls.find((w) => w.id === link.otherWallId) : undefined
  if (!other || !link) {
    return itemFootprint(wall, { ...item, widthIn: along, depthIn: Math.max(depth, adj) }, sku.placement === 'upper')
  }
  const origin = wallEndPoint(wall, end)
  const wallSign = end === 'start' ? 1 : -1
  const otherSign = link.otherEnd === 'start' ? 1 : -1
  const alongWall = (distance: number) => ({
    x: origin.x + wall.dirX * wallSign * distance,
    y: origin.y + wall.dirY * wallSign * distance,
  })
  const alongOther = (distance: number) => ({
    x: origin.x + other.dirX * otherSign * distance,
    y: origin.y + other.dirY * otherSign * distance,
  })
  const shift = (point: { x: number; y: number }, host: Wall, distance: number) => ({
    x: point.x + host.inwardX * distance,
    y: point.y + host.inwardY * distance,
  })

  if (sku.code.startsWith('BBC') || sku.code.startsWith('WBC')) {
    return itemFootprint(wall, item, sku.placement === 'upper')
  }

  if (sku.code.startsWith('WDC')) {
    return {
      item,
      wallId: wall.id,
      points: [
        origin,
        alongWall(along),
        shift(alongWall(along), wall, depth),
        shift(alongOther(adj), other, depth),
        alongOther(adj),
      ],
      depthIn: depth,
      dashed: true,
    }
  }

  return {
    item,
    wallId: wall.id,
    points: [
      origin,
      alongWall(along),
      shift(alongWall(along), wall, depth),
      {
        x: origin.x + wall.inwardX * depth + other.inwardX * depth,
        y: origin.y + wall.inwardY * depth + other.inwardY * depth,
      },
      shift(alongOther(adj), other, depth),
      alongOther(adj),
    ],
    depthIn: depth,
    dashed: sku.placement === 'upper',
  }
}

export function islandAsWall(island: Island): Wall {
  return {
    id: 'island',
    name: island.name,
    lengthIn: island.widthIn,
    role: 'free',
    originX: island.xIn,
    originY: island.yIn,
    dirX: 1,
    dirY: 0,
    inwardX: 0,
    inwardY: 1,
    items: island.items,
    openings: [],
  }
}

export function planBounds(layout: Layout): PlanRect {
  const xs: number[] = []
  const ys: number[] = []
  const push = (x: number, y: number) => {
    xs.push(x)
    ys.push(y)
  }
  for (const wall of layout.walls) {
    const a = wallEndPoint(wall, 'start')
    const b = wallEndPoint(wall, 'end')
    push(a.x, a.y)
    push(b.x, b.y)
    push(a.x + wall.inwardX * 30, a.y + wall.inwardY * 30)
    push(b.x + wall.inwardX * 30, b.y + wall.inwardY * 30)
  }
  if (layout.island?.enabled) {
    push(layout.island.xIn, layout.island.yIn)
    push(layout.island.xIn + layout.island.widthIn, layout.island.yIn + layout.island.depthIn)
  }
  if (xs.length === 0) return { x: 0, y: 0, w: 120, h: 96 }
  const minX = Math.min(...xs) - 36
  const minY = Math.min(...ys) - 36
  const maxX = Math.max(...xs) + 36
  const maxY = Math.max(...ys) + 36
  return { x: minX, y: minY, w: Math.max(48, maxX - minX), h: Math.max(48, maxY - minY) }
}

function wallBaseDepth(wall: Wall): number {
  const depths = wall.items.filter((i) => itemOccupiesRun(i, 'lower')).map((i) => i.depthIn || 24)
  return depths.length ? Math.max(...depths) : 24
}

function rangesOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 - 0.01 && b0 < a1 - 0.01
}

export function computeWalkways(layout: Layout): Walkway[] {
  const walks: Walkway[] = []
  const walls = layout.walls
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const a = walls[i]
      const b = walls[j]
      const parallel = Math.abs(a.dirX * b.dirY - a.dirY * b.dirX) < 0.01
      const facing = a.inwardX * b.inwardX + a.inwardY * b.inwardY < -0.5
      if (!parallel || !facing) continue
      const a0 = wallEndPoint(a, 'start')
      const b0 = wallEndPoint(b, 'start')
      const separation = Math.abs((b0.x - a0.x) * a.inwardX + (b0.y - a0.y) * a.inwardY)
      const clearance = snapInches(separation - wallBaseDepth(a) - wallBaseDepth(b))
      const midOff = a.lengthIn / 2
      const pA = wallPoint(a, midOff, wallBaseDepth(a))
      const pB = wallPoint(b, Math.min(b.lengthIn / 2, b.lengthIn), wallBaseDepth(b))
      walks.push({
        id: `walk-${a.id}-${b.id}`,
        label: `${a.name} ↔ ${b.name}`,
        clearanceIn: clearance,
        x1: pA.x,
        y1: pA.y,
        x2: pB.x,
        y2: pB.y,
        status: clearance < 36 ? 'tight' : clearance < 42 ? 'standard-tight' : 'ok',
      })
    }
  }

  if (layout.island?.enabled) {
    const island = layout.island
    for (const wall of walls) {
      const depth = wallBaseDepth(wall)
      const faceStart = wallPoint(wall, 0, depth)
      const faceEnd = wallPoint(wall, wall.lengthIn, depth)
      const islandNear = nearestIslandClearance(island, faceStart, faceEnd, wall)
      if (islandNear == null) continue
      walks.push({
        id: `walk-island-${wall.id}`,
        label: `Island ↔ ${wall.name}`,
        clearanceIn: islandNear.clearanceIn,
        x1: islandNear.x1,
        y1: islandNear.y1,
        x2: islandNear.x2,
        y2: islandNear.y2,
        status: islandNear.clearanceIn < 36 ? 'tight' : islandNear.clearanceIn < 42 ? 'standard-tight' : 'ok',
      })
    }
  }
  return walks
}

function nearestIslandClearance(
  island: Island,
  faceStart: { x: number; y: number },
  faceEnd: { x: number; y: number },
  wall: Wall,
): { clearanceIn: number; x1: number; y1: number; x2: number; y2: number } | null {
  const horiz = Math.abs(wall.dirX) > 0.5
  if (horiz) {
    const wallY = faceStart.y
    const islandTop = island.yIn
    const islandBot = island.yIn + island.depthIn
    const overlap = rangesOverlap(Math.min(faceStart.x, faceEnd.x), Math.max(faceStart.x, faceEnd.x), island.xIn, island.xIn + island.widthIn)
    if (!overlap) return null
    const clearance = wall.inwardY > 0 ? snapInches(islandTop - wallY) : snapInches(wallY - islandBot)
    const x = island.xIn + island.widthIn / 2
    const y2 = wall.inwardY > 0 ? islandTop : islandBot
    return { clearanceIn: clearance, x1: x, y1: wallY, x2: x, y2 }
  }
  const wallX = faceStart.x
  const islandLeft = island.xIn
  const islandRight = island.xIn + island.widthIn
  const overlap = rangesOverlap(Math.min(faceStart.y, faceEnd.y), Math.max(faceStart.y, faceEnd.y), island.yIn, island.yIn + island.depthIn)
  if (!overlap) return null
  const clearance = wall.inwardX > 0 ? snapInches(islandLeft - wallX) : snapInches(wallX - islandRight)
  const y = island.yIn + island.depthIn / 2
  const x2 = wall.inwardX > 0 ? islandLeft : islandRight
  return { clearanceIn: clearance, x1: wallX, y1: y, x2, y2: y }
}

export interface ElevationBox {
  item: PlacedItem
  x: number
  y: number
  w: number
  h: number
  kind: 'base' | 'wall' | 'tall' | 'filler' | 'appliance' | 'counter' | 'toe'
}

export function elevationBoxes(wall: Wall, room: RoomSettings): ElevationBox[] {
  const boxes: ElevationBox[] = []
  const upperBottom = upperBottomIn(room)
  const upperTop = upperTopIn(room)
  for (const item of wall.items) {
    const sku = getSku(item.stockSku ?? item.sku.replace(/^CUT-/, '')) ?? getSku(item.sku)
    const isFiller = Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(sku?.isFiller)
    const lowerFiller =
      isFiller &&
      item.run !== 'upper' &&
      sku?.placement !== 'both' &&
      !item.sku.startsWith('REP') &&
      !(item.stockSku ?? '').startsWith('REP')
    if (lowerFiller) {
      const h = room.baseHeightIn
      boxes.push({
        item,
        x: item.offsetIn,
        y: room.ceilingHeightIn - h,
        w: item.widthIn,
        h,
        kind: 'filler',
      })
      continue
    }
    const tall = sku?.placement === 'both' || item.sku === 'FRIDGE36' || item.sku.startsWith('REP')
    if (tall) {
      const h = Math.min(item.sku === 'FRIDGE36' ? item.heightIn || 70 : item.heightIn || room.ceilingHeightIn, room.ceilingHeightIn)
      boxes.push({
        item,
        x: item.offsetIn,
        y: room.ceilingHeightIn - h,
        w: item.widthIn,
        h,
        kind: isFiller ? 'filler' : item.sku.startsWith('FRIDGE') ? 'appliance' : 'tall',
      })
      continue
    }
    if (item.run === 'upper' || sku?.placement === 'upper') {
      if (item.sku === 'OTR30' || item.sku === 'HOOD30') {
        const cooktop = room.counterHeightIn
        const clearance = item.sku === 'OTR30' ? 18 : 24
        const bottom = cooktop + clearance
        const h = item.heightIn || (item.sku === 'OTR30' ? 17 : 24)
        boxes.push({
          item,
          x: item.offsetIn,
          y: room.ceilingHeightIn - (bottom + h),
          w: item.widthIn,
          h,
          kind: 'appliance',
        })
        continue
      }
      const h = item.heightIn || room.upperHeightIn
      const top = upperTop
      boxes.push({
        item,
        x: item.offsetIn,
        y: room.ceilingHeightIn - top,
        w: item.widthIn,
        h: Math.min(h, upperTop - upperBottom + 12),
        kind: isFiller ? 'filler' : 'wall',
      })
      continue
    }
    const h = item.sku === 'RANGE30' ? room.counterHeightIn : item.heightIn || room.baseHeightIn
    boxes.push({
      item,
      x: item.offsetIn,
      y: room.ceilingHeightIn - h,
      w: item.widthIn,
      h,
      kind: isFiller ? 'filler' : sku?.isAppliance ? 'appliance' : 'base',
    })
  }
  return boxes
}

export function snapQuarterInch(value: number): number {
  return Math.round(value * 4) / 4
}

export function snapAlongRun(offsetIn: number, widthIn: number, lengthIn: number, anchors: number[] = []): number {
  const max = Math.max(0, lengthIn - widthIn)
  let next = Math.min(max, Math.max(0, snapQuarterInch(offsetIn)))
  const points = [0, max, ...anchors]
  for (const point of points) {
    if (Math.abs(next - point) <= 0.75) return Math.min(max, Math.max(0, snapQuarterInch(point)))
  }
  return next
}

export function overlaps(a: { offsetIn: number; widthIn: number }, b: { offsetIn: number; widthIn: number }): boolean {
  return a.offsetIn < b.offsetIn + b.widthIn - 0.01 && b.offsetIn < a.offsetIn + a.widthIn - 0.01
}

export function verticalOverlap(aBottom: number, aTop: number, bBottom: number, bTop: number): boolean {
  return aBottom < bTop - 0.01 && bBottom < aTop - 0.01
}

/** Floor-relative vertical span used by elevation drawing and collision checks. */
export function itemVerticalSpan(item: PlacedItem, room: RoomSettings): { bottom: number; top: number } {
  const wall: Wall = {
    id: 'span',
    name: 'span',
    lengthIn: Math.max(item.offsetIn + item.widthIn, 1),
    role: 'free',
    originX: 0,
    originY: 0,
    dirX: 1,
    dirY: 0,
    inwardX: 0,
    inwardY: 1,
    items: [item],
    openings: [],
  }
  const box = elevationBoxes(wall, room)[0]
  if (!box) return { bottom: 0, top: item.heightIn || room.baseHeightIn }
  const top = room.ceilingHeightIn - box.y
  const bottom = top - box.h
  return { bottom: snapInches(bottom), top: snapInches(top) }
}

export function openingVerticalSpan(opening: Opening): { bottom: number; top: number } {
  const bottom = opening.kind === 'door' ? 0 : opening.sillIn
  return { bottom, top: bottom + opening.heightIn }
}

export function openingRect(opening: Opening, ceiling: number): { x: number; y: number; w: number; h: number } {
  const bottom = opening.kind === 'door' ? 0 : opening.sillIn
  return {
    x: opening.offsetIn,
    y: ceiling - (bottom + opening.heightIn),
    w: opening.widthIn,
    h: opening.heightIn,
  }
}

export function isSinkSku(item: CatalogItem | PlacedItem): boolean {
  const code = 'sku' in item ? item.sku : item.code
  return /^(SB|VSB|VSD|FSM|CSB)/.test(code)
}

export function hoodClearance(
  wall: Wall,
  room: RoomSettings,
): { range: PlacedItem; hood: PlacedItem; clearanceIn: number; requiredIn: number } | null {
  const range = wall.items.find((i) => i.sku === 'RANGE30')
  if (!range) return null
  const hood = wall.items.find((i) => (i.sku === 'OTR30' || i.sku === 'HOOD30') && overlaps(i, range))
  if (!hood) return null
  const boxes = elevationBoxes(wall, room)
  const rangeBox = boxes.find((b) => b.item.id === range.id)
  const hoodBox = boxes.find((b) => b.item.id === hood.id)
  if (!rangeBox || !hoodBox) return null
  const rangeTopFromFloor = room.ceilingHeightIn - rangeBox.y
  const hoodBottomFromFloor = room.ceilingHeightIn - (hoodBox.y + hoodBox.h)
  return {
    range,
    hood,
    clearanceIn: snapInches(hoodBottomFromFloor - rangeTopFromFloor),
    requiredIn: hood.sku === 'OTR30' ? 18 : 24,
  }
}
