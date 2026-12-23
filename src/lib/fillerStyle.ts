import { formatInches } from './inches'
import { isPlanFiller } from './planLabels'
import type { PlacedItem } from './types'

export const FILLER_FILL = '#f4b860'
export const FILLER_HATCH = '#9a3412'
export const FILLER_HATCH_OPACITY = 0.4
export const FILLER_STROKE = '#9a3412'
export const FILLER_STROKE_WIDTH = 1.2
export const FILLER_CALLOUT_FILL = '#fff8eb'
export const FILLER_CALLOUT_TEXT = '#7c2d12'
export const FILLER_CALLOUT_FONT = 4

/** Callout text such as F 1" or F 4.5". */
export function fillerCalloutLabel(item: Pick<PlacedItem, 'widthIn' | 'label' | 'cutWidthIn'>): string {
  const width = item.cutWidthIn ?? item.widthIn
  return `F ${formatInches(width)}`
}

/** Visual plan depth only. Stored filler depth stays unchanged for BOM and collisions. */
export function fillerVisualDepthIn(
  item: PlacedItem,
  upperRun: boolean,
  islandDepthIn?: number,
): number {
  if (!isPlanFiller(item)) return item.depthIn || (upperRun ? 12 : 24)
  if (islandDepthIn != null) return Math.min(24, islandDepthIn)
  return upperRun ? 12 : 24
}

export function fillerCalloutSize(label: string): { w: number; h: number } {
  return {
    w: Math.max(12, label.length * 2.55 + 3.4),
    h: 6.4,
  }
}

/** Keep the rust border, but leave the amber hatch visible on 1"–2" strips. */
export function fillerStrokeWidth(spanIn: number): number {
  if (spanIn < 2.5) return 0.55
  return FILLER_STROKE_WIDTH
}

export interface CalloutRect {
  x: number
  y: number
  w: number
  h: number
}

function overlaps(a: CalloutRect, b: CalloutRect, pad = 0.6): boolean {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y
}

function calloutRect(x: number, y: number, label: string): CalloutRect {
  const size = fillerCalloutSize(label)
  return { x: x - size.w / 2, y: y - size.h / 2, w: size.w, h: size.h }
}

/** Along-wall half-size of an axis-aligned filler pill. */
export function planFillerBadgeHalfExtent(label: string, dirX: number, dirY: number): number {
  const size = fillerCalloutSize(label)
  return Math.abs(dirX) >= Math.abs(dirY) ? size.w / 2 : size.h / 2
}

/** Keep a wall filler badge inset from both corners by badgeHalfExtent + 2". */
export function clampPlanFillerBadgeAlongWall(alongIn: number, wallLengthIn: number, badgeHalfExtent: number): number {
  const inset = badgeHalfExtent + 2
  if (wallLengthIn <= inset * 2) return wallLengthIn / 2
  return Math.min(wallLengthIn - inset, Math.max(inset, alongIn))
}

export interface PlanFillerBadgeSpan {
  alongIn: number
  halfExtent: number
  minAlong: number
  maxAlong: number
}

/** Slide neighboring wall badges apart so pills such as a corner filler and a 37.5" filler never overlap. */
export function separatePlanFillerBadgeAlongs(badges: PlanFillerBadgeSpan[], gapIn = 1.2): number[] {
  const order = badges.map((badge, index) => ({ ...badge, index })).sort((a, b) => a.alongIn - b.alongIn || a.index - b.index)
  for (let i = 1; i < order.length; i++) {
    const prev = order[i - 1]
    const curr = order[i]
    const need = prev.alongIn + prev.halfExtent + curr.halfExtent + gapIn
    if (curr.alongIn < need) curr.alongIn = Math.min(curr.maxAlong, need)
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const badge = order[i]
    badge.alongIn = Math.min(badge.maxAlong, Math.max(badge.minAlong, badge.alongIn))
    if (i === 0) continue
    const prev = order[i - 1]
    const maxPrev = badge.alongIn - badge.halfExtent - prev.halfExtent - gapIn
    if (prev.alongIn > maxPrev) prev.alongIn = Math.max(prev.minAlong, maxPrev)
  }
  const along = Array<number>(badges.length)
  for (const badge of order) along[badge.index] = badge.alongIn
  return along
}

/** Place an elevation filler pill so it stays in view and off windows, doors, and other pills. */
export function placeElevationFillerCallout(opts: {
  leaderX: number
  preferredY: number
  label: string
  viewWidth: number
  minY: number
  maxY: number
  obstacles: CalloutRect[]
}): { x: number; y: number } {
  const size = fillerCalloutSize(opts.label)
  const halfW = size.w / 2
  const halfH = size.h / 2
  const minX = halfW + 1
  const maxX = opts.viewWidth - halfW - 1
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, x))
  const clampY = (y: number) => Math.min(opts.maxY - halfH, Math.max(opts.minY + halfH, y))
  const candidates: { x: number; y: number }[] = []
  const xShifts = [0, size.w + 1.2, -(size.w + 1.2), size.w * 1.7, -(size.w * 1.7)]
  const yShifts = [0, -(size.h + 1), size.h + 1]
  for (const dy of yShifts) {
    for (const dx of xShifts) candidates.push({ x: clampX(opts.leaderX + dx), y: clampY(opts.preferredY + dy) })
  }
  for (const obstacle of opts.obstacles) {
    candidates.push({ x: clampX(obstacle.x - halfW - 0.8), y: clampY(opts.preferredY) })
    candidates.push({ x: clampX(obstacle.x + obstacle.w + halfW + 0.8), y: clampY(opts.preferredY) })
    candidates.push({ x: clampX(opts.leaderX), y: clampY(obstacle.y - halfH - 0.8) })
    candidates.push({ x: clampX(opts.leaderX), y: clampY(obstacle.y + obstacle.h + halfH + 0.8) })
  }
  candidates.sort((a, b) => {
    const da = (a.x - opts.leaderX) ** 2 + (a.y - opts.preferredY) ** 2
    const db = (b.x - opts.leaderX) ** 2 + (b.y - opts.preferredY) ** 2
    return da - db
  })
  for (const candidate of candidates) {
    const rect = calloutRect(candidate.x, candidate.y, opts.label)
    if (opts.obstacles.some((obstacle) => overlaps(rect, obstacle))) continue
    return candidate
  }
  return { x: clampX(opts.leaderX), y: clampY(opts.preferredY) }
}
