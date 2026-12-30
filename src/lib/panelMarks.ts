import { isCabinetFaceSku } from './cabinetFaces'
import { elevationMirrored } from './elevationLayout'
import { computeWalkways, islandItemPlanRect, islandPlanBox, islandRotation, wallPoint } from './geometry'
import { formatInches } from './inches'
import { fitBoxLabel } from './labels'
import { isPlanFiller, planItemLabelText } from './planLabels'
import type { Island, Layout, PlacedItem, Wall } from './types'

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

function itemShowsEndPanel(item: PlacedItem): boolean {
  return isCabinetFaceSku(item.sku) && Boolean(item.endPanelLeft || item.endPanelRight)
}

/** Finished-edge marks for a wall cabinet. Left is the start edge; right is the end edge. */
export function wallEndPanelMarks(wall: Wall, item: PlacedItem): EndPanelMark[] {
  if (!itemShowsEndPanel(item)) return []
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
  if (!itemShowsEndPanel(item)) return []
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

export interface PlanLabelBox {
  x: number
  y: number
  w: number
  h: number
}

const BACK_PNL_TEXT = 'BACK PNL'
const BACK_PNL_HALO_W = Math.max(12, BACK_PNL_TEXT.length * 3.1 + 2.4)
const BACK_PNL_HALO_H = 5.4
const LABEL_GAP = 0.6

export function backPanelLabelBox(labelX: number, labelY: number): PlanLabelBox {
  return {
    x: labelX - BACK_PNL_HALO_W / 2,
    y: labelY - BACK_PNL_HALO_H / 2,
    w: BACK_PNL_HALO_W,
    h: BACK_PNL_HALO_H,
  }
}

export function planLabelBoxesOverlap(a: PlanLabelBox, b: PlanLabelBox): boolean {
  return a.x < b.x + b.w + LABEL_GAP
    && a.x + a.w + LABEL_GAP > b.x
    && a.y < b.y + b.h + LABEL_GAP
    && a.y + a.h + LABEL_GAP > b.y
}

function textBox(cx: number, cy: number, text: string, fontSize: number, vertical: boolean): PlanLabelBox {
  const textW = Math.max(fontSize, text.length * fontSize * 0.62)
  const textH = fontSize
  const w = vertical ? textH : textW
  const h = vertical ? textW : textH
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

/** Island title anchor used by the plan drawing. */
export function islandTitleAnchor(island: Island): { x: number; y: number; text: string; vertical: boolean } {
  const box = islandPlanBox(island)
  const rotation = islandRotation(island)
  const vertical = rotation === 90 || rotation === 270
  const x = island.backPanel
    ? (rotation === 90 || rotation === 270 ? box.x + box.w / 2 : box.x + box.w - 16)
    : (rotation === 90 ? box.x + box.w - 5 : rotation === 270 ? box.x + 5 : box.x + box.w / 2)
  const y = island.backPanel
    ? (rotation === 90 || rotation === 270 ? box.y + 16 : box.y + box.h / 2)
    : (rotation === 180 ? box.y + box.h - 4 : rotation === 0 ? box.y + 6 : box.y + box.h * 0.78)
  return {
    x,
    y,
    text: `Island ${formatInches(island.widthIn)} × ${formatInches(island.depthIn)}`,
    vertical,
  }
}

/** SKU, island-title, and aisle label boxes that BACK PNL must not cover. */
export function islandPlanObstacleBoxes(layout: Layout): PlanLabelBox[] {
  const boxes: PlanLabelBox[] = []
  const island = layout.island
  if (island?.enabled) {
    const rotation = islandRotation(island)
    const vertical = rotation === 90 || rotation === 270
    for (const item of island.items) {
      if (isPlanFiller(item)) continue
      const depth = Math.min(item.depthIn || 24, island.depthIn)
      const rect = islandItemPlanRect(island, item.offsetIn, item.widthIn, depth)
      const fitted = fitBoxLabel(planItemLabelText(item), Math.max(item.widthIn, 6))
      boxes.push(textBox(rect.x + rect.w / 2, rect.y + rect.h / 2, fitted.text, fitted.fontSize, vertical))
    }
    const title = islandTitleAnchor(island)
    boxes.push(textBox(title.x, title.y, title.text, 4.2, title.vertical))
  }
  computeWalkways(layout).forEach((walk, index) => {
    const vertical = Math.abs(walk.x2 - walk.x1) < 0.5
    const horizontal = Math.abs(walk.y2 - walk.y1) < 0.5
    const text = `${formatInches(walk.clearanceIn)} aisle`
    const x = (walk.x1 + walk.x2) / 2 + (vertical ? 14 : 0)
    const y = (walk.y1 + walk.y2) / 2 + (horizontal ? -10 : 0) + index * 8
    const width = Math.max(4.2, text.length * 4.2 * 0.62)
    // Aisle text uses the default alphabetic baseline, so the box sits above y.
    boxes.push({ x: x - width / 2, y: y - 4.2, w: width, h: 5.4 })
  })
  return boxes
}

function backPanelClears(labelX: number, labelY: number, obstacles: PlanLabelBox[]): boolean {
  const box = backPanelLabelBox(labelX, labelY)
  return obstacles.every((obstacle) => !planLabelBoxesOverlap(box, obstacle))
}

/** Back edge of an island: opposite the cabinet fronts / seating overhang side. */
export function islandBackPanelMark(island: Island, layout: Layout): BackPanelMark | null {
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
  const verticalEdge = Math.abs(x2 - x1) < 0.5
  const edgeLen = verticalEdge ? box.h : box.w
  const halfAlong = (verticalEdge ? BACK_PNL_HALO_H : BACK_PNL_HALO_W) / 2
  const halfOut = (verticalEdge ? BACK_PNL_HALO_W : BACK_PNL_HALO_H) / 2
  const midX = (x1 + x2) / 2
  const midY = (y1 + y2) / 2
  const obstacles = islandPlanObstacleBoxes(layout)
  const alongLimit = Math.max(0, edgeLen / 2 - halfAlong - 1)
  const alongSteps = [0]
  for (let step = 6; step <= alongLimit + 0.01; step += 6) alongSteps.push(step, -step)
  const outwardSteps = [1.6, 7.6, 13.6, 19.6]
  let fallback = offsetPoint(midX, midY, normal.x, normal.y, halfOut + 1.6)
  for (const outward of outwardSteps) {
    for (const along of alongSteps) {
      if (Math.abs(along) > alongLimit + 0.01) continue
      const alongX = verticalEdge ? 0 : along
      const alongY = verticalEdge ? along : 0
      const label = offsetPoint(midX + alongX, midY + alongY, normal.x, normal.y, halfOut + outward)
      fallback = label
      if (backPanelClears(label.x, label.y, obstacles)) {
        return { x1, y1, x2, y2, labelX: label.x, labelY: label.y }
      }
    }
  }
  return { x1, y1, x2, y2, labelX: fallback.x, labelY: fallback.y }
}

/** Visual elevation edge for a stored start/end panel after wall mirroring. */
export function elevationEndPanelSides(
  wall: Pick<Wall, 'dirX' | 'dirY' | 'inwardX' | 'inwardY'> & Partial<Pick<Wall, 'role' | 'id'>>,
  item: PlacedItem,
): { left: boolean; right: boolean } {
  if (!isCabinetFaceSku(item.sku)) return { left: false, right: false }
  const mirrored = elevationMirrored(wall)
  return {
    left: mirrored ? Boolean(item.endPanelRight) : Boolean(item.endPanelLeft),
    right: mirrored ? Boolean(item.endPanelLeft) : Boolean(item.endPanelRight),
  }
}

/** Collect plan points so DEP and BACK PNL labels stay inside the viewBox. */
export function panelMarkPoints(layout: Layout): PlanPoint[] {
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
    const back = islandBackPanelMark(layout.island, layout)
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
