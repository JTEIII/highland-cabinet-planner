import { getSku } from './catalog'
import { addInches, snapInches, subInches } from './inches'
import { panelMarkPoints } from './panelMarks'
import { layoutPolygonVertices } from './polygon'
import { upperBottomIn, upperTopIn } from './rooms'
import type {
  CatalogItem,
  Island,
  IslandRotation,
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
  if (sku?.placement === 'both') return true
  if (item.sku.startsWith('CUT-') || item.stockSku) {
    return item.run === run
  }
  if (!sku) return item.run === run
  if (sku.placement === 'none') return false
  return item.run === run
}

/** Upper-only plan drawing: occupies the upper run and not the lower run. */
export function itemDrawsAsUpper(item: PlacedItem): boolean {
  return itemOccupiesPlanRun(item, 'upper') && !itemOccupiesPlanRun(item, 'lower')
}

export type PlanLayer = 'all' | 'lower' | 'upper'

export interface PlanGhost {
  wallId: string
  offsetIn: number
  widthIn: number
  lower: boolean
  upper: boolean
}

function planSkuCode(item: PlacedItem): string {
  if (item.stockSku) return item.stockSku
  if (item.sku.startsWith('CUT-')) return item.sku.slice(4)
  return item.sku
}

/** Tall pantries, fridge panels, and the fridge footprint block both plan runs. */
export function isTallPlanBlocker(item: PlacedItem): boolean {
  const code = planSkuCode(item)
  const sku = getSku(code)
  return sku?.placement === 'both' || code === 'FRIDGE36' || code.startsWith('REP') || item.sku === 'FRIDGE36' || item.sku.startsWith('REP')
}

export function itemOccupiesPlanRun(item: PlacedItem, run: RunKind): boolean {
  if (isTallPlanBlocker(item)) return true
  return itemOccupiesRun(item, run)
}

export function itemVisibleOnPlanLayer(item: PlacedItem, layer: PlanLayer): boolean {
  if (layer === 'all') return itemOccupiesPlanRun(item, 'lower') || itemOccupiesPlanRun(item, 'upper')
  if (layer === 'lower') return itemOccupiesPlanRun(item, 'lower')
  return itemOccupiesPlanRun(item, 'upper')
}

export function planLayerItems(items: PlacedItem[], layer: PlanLayer): PlacedItem[] {
  return items.filter((item) => itemVisibleOnPlanLayer(item, layer))
}

export function planLayerShowsIsland(layer: PlanLayer): boolean {
  return layer !== 'upper'
}

export function planLayerShowsWalkways(layer: PlanLayer): boolean {
  return layer !== 'upper'
}

export function ghostVisibleOnPlanLayer(ghost: Pick<PlanGhost, 'wallId' | 'lower' | 'upper'>, layer: PlanLayer): boolean {
  if (ghost.wallId === 'island') return planLayerShowsIsland(layer)
  if (layer === 'all') return true
  if (layer === 'lower') return ghost.lower
  return ghost.upper
}

export function planGhostRunsForSku(code: string, run: RunKind): { lower: boolean; upper: boolean } {
  const sku = getSku(code)
  const tall = sku?.placement === 'both' || code === 'FRIDGE36' || code.startsWith('REP')
  if (tall) return { lower: true, upper: true }
  if (run === 'upper') return { lower: false, upper: true }
  return { lower: true, upper: false }
}

export function planGhostRunsForItem(item: PlacedItem): { lower: boolean; upper: boolean } {
  return {
    lower: itemVisibleOnPlanLayer(item, 'lower'),
    upper: itemVisibleOnPlanLayer(item, 'upper'),
  }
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

/** Project a plan point onto the wall direction. Used by drag on straight and angled walls. */
export function offsetAlongWall(wall: Pick<Wall, 'originX' | 'originY' | 'dirX' | 'dirY'>, x: number, y: number): number {
  return (x - wall.originX) * wall.dirX + (y - wall.originY) * wall.dirY
}

/** Outside offset for a wall name, clearing any outswing door leaf. */
export function wallLabelDepth(wall: Pick<Wall, 'openings'>): number {
  const outswing = wall.openings
    .filter((opening) => opening.kind === 'door' && opening.swing === 'out')
    .reduce((max, opening) => Math.max(max, opening.widthIn), 0)
  return outswing > 0 ? -(outswing + 18) : -16
}

/** Readable plan-label rotation in degrees. Keeps text right-side up on angled walls. */
export function planLabelAngleDeg(wall: Pick<Wall, 'dirX' | 'dirY'>): number {
  let deg = (Math.atan2(wall.dirY, wall.dirX) * 180) / Math.PI
  if (deg > 90) deg -= 180
  if (deg < -90) deg += 180
  return deg
}

export interface DoorSwingGeometry {
  hinge: { x: number; y: number }
  latch: { x: number; y: number }
  leafTip: { x: number; y: number }
  arcPath: string
  points: { x: number; y: number }[]
}

function openingSwing(opening: Opening): 'in' | 'out' | null {
  if (opening.kind !== 'door') return null
  if (opening.swing === 'in' || opening.swing === 'out') return opening.swing
  return null
}

/** MagicPlan-style door leaf and 90° swing arc in plan inches. */
export function doorSwingGeometry(wall: Wall, opening: Opening): DoorSwingGeometry | null {
  const swing = openingSwing(opening)
  if (!swing) return null
  const hingeAtStart = opening.hinge !== 'end'
  const hingeOffset = hingeAtStart ? opening.offsetIn : opening.offsetIn + opening.widthIn
  const latchOffset = hingeAtStart ? opening.offsetIn + opening.widthIn : opening.offsetIn
  const hinge = wallPoint(wall, hingeOffset, 0)
  const latch = wallPoint(wall, latchOffset, 0)
  const openSign = swing === 'in' ? 1 : -1
  const leafTip = {
    x: hinge.x + wall.inwardX * openSign * opening.widthIn,
    y: hinge.y + wall.inwardY * openSign * opening.widthIn,
  }
  const lx = latch.x - hinge.x
  const ly = latch.y - hinge.y
  const tx = leafTip.x - hinge.x
  const ty = leafTip.y - hinge.y
  const sweep = lx * ty - ly * tx > 0 ? 1 : 0
  const radius = opening.widthIn
  const arcPath = `M ${latch.x} ${latch.y} A ${radius} ${radius} 0 0 ${sweep} ${leafTip.x} ${leafTip.y}`
  const mid = {
    x: hinge.x + (lx + tx) * Math.SQRT1_2,
    y: hinge.y + (ly + ty) * Math.SQRT1_2,
  }
  return { hinge, latch, leafTip, arcPath, points: [hinge, latch, leafTip, mid] }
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
  const dashed = itemDrawsAsUpper(item)
  if (!end) return itemFootprint(wall, item, dashed)
  const link = findCornerLinks(layout.walls).find((l) => l.wallId === wall.id && l.end === end)
  const other = link ? layout.walls.find((w) => w.id === link.otherWallId) : undefined
  if (!other || !link) {
    return itemFootprint(wall, { ...item, widthIn: along, depthIn: Math.max(depth, adj) }, dashed)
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
    return itemFootprint(wall, item, dashed)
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
      dashed,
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
    dashed,
  }
}

export function islandRotation(island: Island): IslandRotation {
  const rotation = island.rotationDeg
  return rotation === 90 || rotation === 180 || rotation === 270 ? rotation : 0
}

export function islandPlanBox(island: Island): { x: number; y: number; w: number; h: number; rotationDeg: IslandRotation } {
  const rotationDeg = islandRotation(island)
  const vertical = rotationDeg === 90 || rotationDeg === 270
  return {
    x: island.xIn,
    y: island.yIn,
    w: vertical ? island.depthIn : island.widthIn,
    h: vertical ? island.widthIn : island.depthIn,
    rotationDeg,
  }
}

export function islandItemPlanRect(
  island: Island,
  offsetIn: number,
  widthIn: number,
  itemDepthIn: number,
): { x: number; y: number; w: number; h: number } {
  const box = islandPlanBox(island)
  const depth = Math.min(itemDepthIn, island.depthIn)
  if (box.rotationDeg === 90) {
    return { x: box.x, y: box.y + offsetIn, w: depth, h: widthIn }
  }
  if (box.rotationDeg === 180) {
    return { x: box.x + offsetIn, y: box.y, w: widthIn, h: depth }
  }
  if (box.rotationDeg === 270) {
    return { x: box.x + box.w - depth, y: box.y + offsetIn, w: depth, h: widthIn }
  }
  return { x: box.x + offsetIn, y: box.y + box.h - depth, w: widthIn, h: depth }
}

export function islandOrientationLabel(island: Island): string {
  const rotation = islandRotation(island)
  if (rotation === 90) return 'Vertical · seating right (90°)'
  if (rotation === 180) return 'Horizontal · seating bottom (180°)'
  if (rotation === 270) return 'Vertical · seating left (270°)'
  return 'Horizontal · seating top (0°)'
}

export function islandAsWall(island: Island): Wall {
  const box = islandPlanBox(island)
  const pose =
    box.rotationDeg === 90
      ? { originX: box.x, originY: box.y, dirX: 0, dirY: 1, inwardX: 1, inwardY: 0 }
      : box.rotationDeg === 180
        ? { originX: box.x, originY: box.y, dirX: 1, dirY: 0, inwardX: 0, inwardY: 1 }
        : box.rotationDeg === 270
          ? { originX: box.x + box.w, originY: box.y, dirX: 0, dirY: 1, inwardX: -1, inwardY: 0 }
          : { originX: box.x, originY: box.y + box.h, dirX: 1, dirY: 0, inwardX: 0, inwardY: -1 }
  return {
    id: 'island',
    name: island.name,
    lengthIn: island.widthIn,
    role: 'free',
    ...pose,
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
  const polygon = layoutPolygonVertices(layout)
  if (polygon) {
    for (const vertex of polygon) push(vertex.x, vertex.y)
  }
  for (const wall of layout.walls) {
    const a = wallEndPoint(wall, 'start')
    const b = wallEndPoint(wall, 'end')
    push(a.x, a.y)
    push(b.x, b.y)
    const label = wallPoint(wall, wall.lengthIn / 2, wallLabelDepth(wall) - 6)
    push(label.x, label.y)
    push(label.x + wall.dirX * 22, label.y + wall.dirY * 22)
    push(label.x - wall.dirX * 22, label.y - wall.dirY * 22)
    push(a.x + wall.inwardX * 30, a.y + wall.inwardY * 30)
    push(b.x + wall.inwardX * 30, b.y + wall.inwardY * 30)
    for (const opening of wall.openings) {
      const swing = doorSwingGeometry(wall, opening)
      if (!swing) continue
      for (const point of swing.points) push(point.x, point.y)
    }
    for (const item of wall.items) {
      const sku = getSku(item.sku)
      const footprint = sku?.isCorner ? cornerFootprint(wall, item, layout) : itemFootprint(wall, item, itemDrawsAsUpper(item))
      if (!footprint) continue
      for (const point of footprint.points) push(point.x, point.y)
    }
  }
  if (layout.island?.enabled) {
    const box = islandPlanBox(layout.island)
    push(box.x, box.y)
    push(box.x + box.w, box.y + box.h)
  }
  for (const point of panelMarkPoints(layout)) push(point.x, point.y)
  if (xs.length === 0) return { x: 0, y: 0, w: 120, h: 96 }
  const minX = Math.min(...xs) - 36
  const minY = Math.min(...ys) - 36
  const maxX = Math.max(...xs) + 36
  const maxY = Math.max(...ys) + 36
  return { x: minX, y: minY, w: Math.max(48, maxX - minX), h: Math.max(48, maxY - minY) }
}

function wallSpan(wall: Wall): { start: number; end: number } {
  const start = Math.abs(wall.dirX) > 0.5 ? wall.originX : wall.originY
  const end = start + (Math.abs(wall.dirX) > 0.5 ? wall.dirX : wall.dirY) * wall.lengthIn
  return { start: Math.min(start, end), end: Math.max(start, end) }
}

function walkSampleAlong(a: Wall, b: Wall, layout: Layout): number {
  const horizontal = Math.abs(a.dirX) > 0.5
  const aSpan = wallSpan(a)
  const bSpan = wallSpan(b)
  const start = Math.max(aSpan.start, bSpan.start)
  const end = Math.min(aSpan.end, bSpan.end)
  let absolute = start <= end
    ? (start + end) / 2
    : horizontal
      ? a.originX + a.dirX * (a.lengthIn / 2)
      : a.originY + a.dirY * (a.lengthIn / 2)
  if (layout.island?.enabled && start <= end) {
    const box = islandPlanBox(layout.island)
    const islandStart = horizontal ? box.x : box.y
    const islandEnd = horizontal ? box.x + box.w : box.y + box.h
    const gaps = [
      { start, end: Math.min(end, islandStart) },
      { start: Math.max(start, islandEnd), end },
    ].filter((gap) => gap.end - gap.start >= 6)
    gaps.sort((left, right) => right.end - right.start - (left.end - left.start))
    if (gaps[0]) absolute = (gaps[0].start + gaps[0].end) / 2
    const inset = 28
    if (absolute < start + inset && gaps[0] && gaps[0].end - gaps[0].start >= 8) {
      absolute = Math.min(gaps[0].end - 2, start + inset)
    }
    if (absolute > end - inset && gaps[0] && gaps[0].end - gaps[0].start >= 8) {
      absolute = Math.max(gaps[0].start + 2, end - inset)
    }
  }
  return horizontal ? (absolute - a.originX) * (a.dirX || 1) : (absolute - a.originY) * (a.dirY || 1)
}

function sampleOnWall(wall: Wall, source: Wall, sourceOffset: number): number {
  const absolute = Math.abs(source.dirX) > 0.5
    ? source.originX + source.dirX * sourceOffset
    : source.originY + source.dirY * sourceOffset
  const offset = Math.abs(wall.dirX) > 0.5
    ? (absolute - wall.originX) * (wall.dirX || 1)
    : (absolute - wall.originY) * (wall.dirY || 1)
  return Math.min(wall.lengthIn, Math.max(0, offset))
}

const ALCOVE_FIXTURE_SKUS = new Set(['TUB30', 'TUB60', 'SHOWER36', 'SHOWER60'])

function wallBaseDepth(wall: Wall, layout: Layout): number {
  const bath = layout.preset === 'bath-vanity'
  const depths = wall.items
    .filter((item) => itemOccupiesRun(item, 'lower'))
    .filter((item) => !bath || !ALCOVE_FIXTURE_SKUS.has(item.sku))
    .map((item) => item.depthIn || (bath ? 0 : 24))
  if (depths.length) return Math.max(...depths)
  return bath ? 0 : 24
}

function walkwayStatus(layout: Layout, clearanceIn: number): Walkway['status'] {
  if (layout.preset === 'bath-vanity') {
    return clearanceIn < 21 ? 'tight' : clearanceIn < 24 ? 'standard-tight' : 'ok'
  }
  return clearanceIn < 36 ? 'tight' : clearanceIn < 42 ? 'standard-tight' : 'ok'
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
      const clearance = snapInches(separation - wallBaseDepth(a, layout) - wallBaseDepth(b, layout))
      const sample = walkSampleAlong(a, b, layout)
      const pA = wallPoint(a, sample, wallBaseDepth(a, layout))
      const pB = wallPoint(b, sampleOnWall(b, a, sample), wallBaseDepth(b, layout))
      walks.push({
        id: `walk-${a.id}-${b.id}`,
        label: `${a.name} ↔ ${b.name}`,
        clearanceIn: clearance,
        x1: pA.x,
        y1: pA.y,
        x2: pB.x,
        y2: pB.y,
        status: walkwayStatus(layout, clearance),
      })
    }
  }

  if (layout.island?.enabled) {
    const island = layout.island
    for (const wall of walls) {
      const depth = wallBaseDepth(wall, layout)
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
        status: walkwayStatus(layout, islandNear.clearanceIn),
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
  const box = islandPlanBox(island)
  const horiz = Math.abs(wall.dirX) > 0.5
  if (horiz) {
    const wallY = faceStart.y
    const islandTop = box.y
    const islandBot = box.y + box.h
    const overlap = rangesOverlap(Math.min(faceStart.x, faceEnd.x), Math.max(faceStart.x, faceEnd.x), box.x, box.x + box.w)
    if (!overlap) return null
    const clearance = wall.inwardY > 0 ? snapInches(islandTop - wallY) : snapInches(wallY - islandBot)
    const x = box.x + box.w / 2
    const y2 = wall.inwardY > 0 ? islandTop : islandBot
    return { clearanceIn: clearance, x1: x, y1: wallY, x2: x, y2 }
  }
  const wallX = faceStart.x
  const islandLeft = box.x
  const islandRight = box.x + box.w
  const overlap = rangesOverlap(Math.min(faceStart.y, faceEnd.y), Math.max(faceStart.y, faceEnd.y), box.y, box.y + box.h)
  if (!overlap) return null
  const clearance = wall.inwardX > 0 ? snapInches(islandLeft - wallX) : snapInches(wallX - islandRight)
  const y = box.y + box.h / 2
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
    if (item.sku.startsWith('KD')) {
      const top = room.baseHeightIn
      const h = item.heightIn || 7.5
      boxes.push({
        item,
        x: item.offsetIn,
        y: room.ceilingHeightIn - top,
        w: item.widthIn,
        h,
        kind: 'base',
      })
      continue
    }
    if (item.run === 'upper') {
      if (item.sku === 'OTR30' || item.sku === 'HOOD30' || item.sku === 'HOOD36') {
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
      const stored = item.heightIn || room.upperHeightIn
      // Short upper fillers, including 24" over-fridge cuts, stay at their stored height and hang from the top of the upper run.
      const h = isFiller && item.heightIn > 0 && item.heightIn < room.upperHeightIn ? item.heightIn : stored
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

export function isRangeHoodSku(sku: string): boolean {
  return sku === 'HOOD30' || sku === 'HOOD36'
}

/** Center a hood over the first range when that upper span is clear. */
export function hoodOffsetOverRange(wall: Wall, hoodWidthIn: number): number | null {
  const range = wall.items.find((item) => item.sku === 'RANGE30' || item.sku === 'RANGE36')
  if (!range) return null
  const centered = range.offsetIn + range.widthIn / 2 - hoodWidthIn / 2
  const offsetIn = Math.min(Math.max(0, centered), Math.max(0, wall.lengthIn - hoodWidthIn))
  const span = { offsetIn, widthIn: hoodWidthIn }
  const blocked = wall.items.some((item) => item.run === 'upper' && overlaps(item, span))
  return blocked ? null : offsetIn
}

export function hoodPlanLabel(sku: string): string | null {
  if (sku === 'HOOD36') return '36" HOOD'
  if (sku === 'HOOD30') return '30" HOOD'
  return null
}

/** Side gaps of 1"–6" between a hood and the nearest upper cabinet on each side. */
export function hoodSideGaps(
  wall: Wall,
  hood: PlacedItem,
): { gapIn: number; startIn: number; endIn: number }[] {
  const hoodStart = hood.offsetIn
  const hoodEnd = hood.offsetIn + hood.widthIn
  const neighbors = wall.items.filter((item) => item.run === 'upper' && item.id !== hood.id && !isRangeHoodSku(item.sku))
  const gaps: { gapIn: number; startIn: number; endIn: number }[] = []
  const left = neighbors
    .filter((item) => item.offsetIn + item.widthIn <= hoodStart + 0.01)
    .sort((a, b) => b.offsetIn + b.widthIn - (a.offsetIn + a.widthIn))[0]
  const right = neighbors
    .filter((item) => item.offsetIn >= hoodEnd - 0.01)
    .sort((a, b) => a.offsetIn - b.offsetIn)[0]
  if (left) {
    const gapIn = snapInches(hoodStart - (left.offsetIn + left.widthIn))
    if (gapIn >= 1 && gapIn <= 6) gaps.push({ gapIn, startIn: left.offsetIn + left.widthIn, endIn: hoodStart })
  }
  if (right) {
    const gapIn = snapInches(right.offsetIn - hoodEnd)
    if (gapIn >= 1 && gapIn <= 6) gaps.push({ gapIn, startIn: hoodEnd, endIn: right.offsetIn })
  }
  return gaps
}

export function hoodClearance(
  wall: Wall,
  room: RoomSettings,
): { range: PlacedItem; hood: PlacedItem; clearanceIn: number; requiredIn: number } | null {
  const range = wall.items.find((i) => i.sku === 'RANGE30')
  if (!range) return null
  const hood = wall.items.find((i) => (i.sku === 'OTR30' || i.sku === 'HOOD30' || i.sku === 'HOOD36') && overlaps(i, range))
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
