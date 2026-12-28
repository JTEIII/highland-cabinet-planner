import { elevationMirrored } from './elevationLayout'
import { islandItemPlanRect, islandPlanBox, islandRotation, wallPoint } from './geometry'
import type { Island, PlacedItem, Wall } from './types'

export interface PlanPoint {
  x: number
  y: number
}

export interface EndPanelMark {
  side: 'left' | 'right'
  x1: number
  y1: number
  x2: number
  y2: number
  labelX: number
  labelY: number
}

export interface BackPanelMark {
  x1: number
  y1: number
  x2: number
  y2: number
  labelX: number
  labelY: number
}

function offsetPoint(x: number, y: number, nx: number, ny: number, distance: number): PlanPoint {
  const length = Math.hypot(nx, ny) || 1
  return { x: x + (nx / length) * distance, y: y + (ny / length) * distance }
}

function outwardNormal(x1: number, y1: number, x2: number, y2: number, insideX: number, insideY: number): PlanPoint {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = Math.hypot(dx, dy) || 1
  let nx = -dy / length
  let ny = dx / length
  const midX = (x1 + x2) / 2
  const midY = (y1 + y2) / 2
  if ((insideX - midX) * nx + (insideY - midY) * ny > 0) {
    nx = -nx
    ny = -ny
  }
  return { x: nx, y: ny }
}

function markFromEdge(
  side: 'left' | 'right',
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  insideX: number,
  insideY: number,
): EndPanelMark {
  const normal = outwardNormal(x1, y1, x2, y2, insideX, insideY)
  const label = offsetPoint((x1 + x2) / 2, (y1 + y2) / 2, normal.x, normal.y, 9)
  return { side, x1, y1, x2, y2, labelX: label.x, labelY: label.y }
}

/** Finished-edge marks for a wall cabinet. Left is the start edge; right is the end edge. */
export function wallEndPanelMarks(wall: Wall, item: PlacedItem): EndPanelMark[] {
  if (!item.endPanelLeft && !item.endPanelRight) return []
  const depth = item.depthIn || 24
  const startA = wallPoint(wall, item.offsetIn, 0)
  const startB = wallPoint(wall, item.offsetIn, depth)
  const endA = wallPoint(wall, item.offsetIn + item.widthIn, 0)
  const endB = wallPoint(wall, item.offsetIn + item.widthIn, depth)
  const inside = wallPoint(wall, item.offsetIn + item.widthIn / 2, depth / 2)
  const marks: EndPanelMark[] = []
  if (item.endPanelLeft) marks.push(markFromEdge('left', startA.x, startA.y, startB.x, startB.y, inside.x, inside.y))
  if (item.endPanelRight) marks.push(markFromEdge('right', endA.x, endA.y, endB.x, endB.y, inside.x, inside.y))
  return marks
}

/** Finished-edge marks for an island cabinet, using the island run direction. */
export function islandEndPanelMarks(island: Island, item: PlacedItem): EndPanelMark[] {
  if (!item.endPanelLeft && !item.endPanelRight) return []
  const depth = Math.min(item.depthIn || 24, island.depthIn)
  const rect = islandItemPlanRect(island, item.offsetIn, item.widthIn, depth)
  const rotation = islandRotation(island)
  const verticalRun = rotation === 90 || rotation === 270
  const start = verticalRun
    ? { x1: rect.x, y1: rect.y, x2: rect.x + rect.w, y2: rect.y }
    : { x1: rect.x, y1: rect.y, x2: rect.x, y2: rect.y + rect.h }
  const end = verticalRun
    ? { x1: rect.x, y1: rect.y + rect.h, x2: rect.x + rect.w, y2: rect.y + rect.h }
    : { x1: rect.x + rect.w, y1: rect.y, x2: rect.x + rect.w, y2: rect.y + rect.h }
  const insideX = rect.x + rect.w / 2
  const insideY = rect.y + rect.h / 2
  const frontShift =
    rotation === 90 ? { x: -1, y: 0 } : rotation === 180 ? { x: 0, y: -1 } : rotation === 270 ? { x: 1, y: 0 } : { x: 0, y: 1 }
  const marks: EndPanelMark[] = []
  if (item.endPanelLeft) marks.push(markFromEdge('left', start.x1, start.y1, start.x2, start.y2, insideX, insideY))
  if (item.endPanelRight) marks.push(markFromEdge('right', end.x1, end.y1, end.x2, end.y2, insideX, insideY))
  return marks.map((mark) => {
    const midX = (mark.x1 + mark.x2) / 2
    const midY = (mark.y1 + mark.y2) / 2
    const outwardX = mark.labelX - midX
    const outwardY = mark.labelY - midY
    const outwardLen = Math.hypot(outwardX, outwardY) || 1
    // Keep island DEP tags inside the cabinet so they stay out of the walkway aisle labels.
    return {
      ...mark,
      labelX: midX - (outwardX / outwardLen) * 7 + frontShift.x * 6,
      labelY: midY - (outwardY / outwardLen) * 7 + frontShift.y * 6,
    }
  })
}

/** Back edge of an island: opposite the cabinet fronts / seating overhang side. */
export function islandBackPanelMark(island: Island): BackPanelMark | null {
  if (!island.backPanel) return null
  const box = islandPlanBox(island)
  const rotation = islandRotation(island)
  let x1 = box.x
  let y1 = box.y
  let x2 = box.x + box.w
  let y2 = box.y
  if (rotation === 90) {
    x1 = box.x + box.w
    y1 = box.y
    x2 = box.x + box.w
    y2 = box.y + box.h
  } else if (rotation === 180) {
    x1 = box.x
    y1 = box.y + box.h
    x2 = box.x + box.w
    y2 = box.y + box.h
  } else if (rotation === 270) {
    x1 = box.x
    y1 = box.y
    x2 = box.x
    y2 = box.y + box.h
  }
  const insideX = box.x + box.w / 2
  const insideY = box.y + box.h / 2
  const normal = outwardNormal(x1, y1, x2, y2, insideX, insideY)
  // Sit the callout just inside the island so it stays off aisle labels in the walkway.
  const label = offsetPoint((x1 + x2) / 2, (y1 + y2) / 2, -normal.x, -normal.y, 5)
  return { x1, y1, x2, y2, labelX: label.x, labelY: label.y }
}

/** Visual elevation edge for a stored start/end panel after wall mirroring. */
export function elevationEndPanelSides(
  wall: Pick<Wall, 'dirX' | 'dirY' | 'inwardX' | 'inwardY'> & Partial<Pick<Wall, 'role' | 'id'>>,
  item: PlacedItem,
): { left: boolean; right: boolean } {
  const mirrored = elevationMirrored(wall)
  return {
    left: mirrored ? Boolean(item.endPanelRight) : Boolean(item.endPanelLeft),
    right: mirrored ? Boolean(item.endPanelLeft) : Boolean(item.endPanelRight),
  }
}

export function itemHasEndPanel(item: PlacedItem): boolean {
  return Boolean(item.endPanelLeft || item.endPanelRight)
}

/** Collect plan points so DEP and BACK PNL labels stay inside the viewBox. */
export function panelMarkPoints(layout: { walls: Wall[]; island: Island | null }): PlanPoint[] {
  const points: PlanPoint[] = []
  const pushHalo = (x: number, y: number, text: string) => {
    const halfW = Math.max(12, text.length * 3.1 + 2.4) / 2
    const halfH = 2.7
    points.push(
      { x: x - halfW, y: y - halfH },
      { x: x + halfW, y: y + halfH },
    )
  }
  for (const wall of layout.walls) {
    for (const item of wall.items) {
      for (const mark of wallEndPanelMarks(wall, item)) {
        points.push({ x: mark.x1, y: mark.y1 }, { x: mark.x2, y: mark.y2 })
        pushHalo(mark.labelX, mark.labelY, 'DEP')
      }
    }
  }
  if (layout.island?.enabled) {
    for (const item of layout.island.items) {
      for (const mark of islandEndPanelMarks(layout.island, item)) {
        points.push({ x: mark.x1, y: mark.y1 }, { x: mark.x2, y: mark.y2 })
        pushHalo(mark.labelX, mark.labelY, 'DEP')
      }
    }
    const back = islandBackPanelMark(layout.island)
    if (back) {
      points.push({ x: back.x1, y: back.y1 }, { x: back.x2, y: back.y2 })
      pushHalo(back.labelX, back.labelY, 'BACK PNL')
    }
  }
  return points
}

/** Keep a DEP tag inside the cabinet face so it stays off neighboring cabinets. */
export function elevationDepTag(
  edgeX: number,
  boxY: number,
  boxW: number,
  viewWidth: number,
  side: 'left' | 'right',
): { x: number; y: number; w: number; h: number } {
  const w = Math.min(11.2, Math.max(7.4, boxW - 1.4))
  const h = 4.8
  const inset = 0.55
  const preferred = side === 'left' ? edgeX + inset : edgeX - w - inset
  const cabinetLeft = side === 'left' ? edgeX : edgeX - boxW
  const cabinetRight = side === 'left' ? edgeX + boxW : edgeX
  const minX = Math.max(0.4, cabinetLeft + 0.3)
  const maxX = Math.min(viewWidth - w - 0.4, cabinetRight - w - 0.3)
  const x = Math.min(Math.max(preferred, minX), Math.max(minX, maxX))
  const y = Math.max(0.6, boxY + 6.4)
  return { x, y, w, h }
}
