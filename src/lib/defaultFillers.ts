import { getSku, isBathFixtureSku } from './catalog'
import { customFillerSpec } from './fillers'
import { findCornerLinks, firstGapOffset, itemOccupiesRun } from './geometry'
import { newId } from './ids'
import { snapInches } from './inches'
import type { Layout, PlacedItem, RunKind, Wall } from './types'

export const WALL_BUTT_FILLER_IN = 1
export const FRIDGE_BAY_WIDTH_IN = 39
export const FRIDGE_SIDE_FILLER_IN = 1.5
export const FRIDGE_FILLER_HEIGHT_IN = 24
export const FRIDGE_BAY_SPACE_MESSAGE = 'Need 39" of open wall space for a standard fridge bay.'

const EPS = 0.05

function isFillerItem(item: PlacedItem): boolean {
  return Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(getSku(item.sku)?.isFiller)
}

/** Base, vanity, and wall cabinets that should get a 1" filler when they sit on a wall edge. */
export function isWallButtCabinet(item: PlacedItem, run: RunKind): boolean {
  if (isFillerItem(item) || isBathFixtureSku(item.sku)) return false
  const sku = getSku(item.sku)
  if (!sku || sku.isAppliance || sku.isPanel || sku.isFiller || sku.isCorner) return false
  if (sku.placement === 'both') return false
  if (run === 'upper') return item.run === 'upper' && sku.placement === 'upper'
  return item.run === 'lower' && (sku.placement === 'lower' || sku.category.startsWith('Vanity') || sku.category.startsWith('Base'))
}

function fillerItem(layout: Layout, run: RunKind, offsetIn: number, widthIn: number, heightIn?: number): PlacedItem {
  const spec = customFillerSpec(widthIn, run, layout.room.upperHeightIn)
  const fridgeCut = heightIn === FRIDGE_FILLER_HEIGHT_IN
  return {
    id: newId('item'),
    sku: fridgeCut ? 'CUT-WF330' : spec.sku,
    run,
    offsetIn: snapInches(offsetIn),
    widthIn: spec.cutWidthIn,
    heightIn: fridgeCut ? FRIDGE_FILLER_HEIGHT_IN : spec.heightIn,
    depthIn: spec.depthIn,
    stockSku: fridgeCut ? 'WF330' : spec.stockSku,
    cutWidthIn: spec.cutWidthIn,
    label: spec.label,
  }
}

function runItems(wall: Wall, run: RunKind): PlacedItem[] {
  return wall.items.filter((item) => itemOccupiesRun(item, run)).sort((a, b) => a.offsetIn - b.offsetIn || a.id.localeCompare(b.id))
}

function packedChain(items: PlacedItem[], fromStart: boolean): PlacedItem[] {
  if (items.length === 0) return []
  const ordered = fromStart ? items : [...items].reverse()
  const chain = [ordered[0]]
  for (let i = 1; i < ordered.length; i++) {
    const prev = chain[chain.length - 1]
    const next = ordered[i]
    const gap = fromStart
      ? next.offsetIn - (prev.offsetIn + prev.widthIn)
      : prev.offsetIn - (next.offsetIn + next.widthIn)
    if (gap > EPS) break
    chain.push(next)
  }
  return chain
}

/** Wall ends that meet an adjoining perpendicular wall. Those inside corners are not wall-butt edges. */
export function insideCornerEnds(layout: Layout, wall: Wall): { start: boolean; end: boolean } {
  const links = findCornerLinks(layout.walls).filter((link) => link.wallId === wall.id)
  return {
    start: links.some((link) => link.end === 'start'),
    end: links.some((link) => link.end === 'end'),
  }
}

function applyRunWallFillers(layout: Layout, wall: Wall, run: RunKind): Wall {
  let items = wall.items.map((item) => ({ ...item }))
  const corners = insideCornerEnds(layout, wall)
  const startEdge = 0
  const endEdge = wall.lengthIn

  const shiftChain = (chain: PlacedItem[], delta: number) => {
    const ids = new Set(chain.map((item) => item.id))
    items = items.map((item) => (ids.has(item.id) ? { ...item, offsetIn: snapInches(item.offsetIn + delta) } : item))
  }

  const current = () => runItems({ ...wall, items }, run)

  const endChain = packedChain(current(), false)
  const endCabinet = endChain[0]
  if (
    !corners.end &&
    endCabinet &&
    isWallButtCabinet(endCabinet, run) &&
    Math.abs(endCabinet.offsetIn + endCabinet.widthIn - endEdge) <= EPS
  ) {
    const chainStart = Math.min(...endChain.map((item) => item.offsetIn))
    const limit = startEdge
    if (chainStart - WALL_BUTT_FILLER_IN >= limit - EPS) {
      const blocked = current().some((item) => !endChain.some((row) => row.id === item.id) && item.offsetIn + item.widthIn > chainStart - WALL_BUTT_FILLER_IN + EPS && item.offsetIn < chainStart - EPS)
      if (!blocked) {
        shiftChain(endChain, -WALL_BUTT_FILLER_IN)
        items.push(fillerItem(layout, run, endEdge - WALL_BUTT_FILLER_IN, WALL_BUTT_FILLER_IN))
      }
    }
  }

  const startChain = packedChain(current(), true)
  const startCabinet = startChain[0]
  if (
    !corners.start &&
    startCabinet &&
    isWallButtCabinet(startCabinet, run) &&
    Math.abs(startCabinet.offsetIn - startEdge) <= EPS
  ) {
    const chainEnd = Math.max(...startChain.map((item) => item.offsetIn + item.widthIn))
    if (chainEnd + WALL_BUTT_FILLER_IN <= endEdge + EPS) {
      const blocked = current().some((item) => !startChain.some((row) => row.id === item.id) && item.offsetIn < chainEnd + WALL_BUTT_FILLER_IN - EPS && item.offsetIn + item.widthIn > chainEnd + EPS)
      if (!blocked) {
        shiftChain(startChain, WALL_BUTT_FILLER_IN)
        items.push(fillerItem(layout, run, startEdge, WALL_BUTT_FILLER_IN))
      }
    }
  }

  return { ...wall, items }
}

/** Insert 1" wall-butt fillers. Call from new placement and the Step 3 button, never from share-link decode. */
export function applyDefaultWallFillers(layout: Layout, wallId?: string): Layout {
  return {
    ...layout,
    walls: layout.walls.map((wall) => {
      if (wallId && wall.id !== wallId) return wall
      const lower = applyRunWallFillers(layout, wall, 'lower')
      return applyRunWallFillers({ ...layout, walls: layout.walls.map((row) => (row.id === wall.id ? lower : row)) }, lower, 'upper')
    }),
  }
}

export function fridgeBayFits(wall: Wall, offsetIn: number): boolean {
  const start = snapInches(offsetIn)
  const end = start + FRIDGE_BAY_WIDTH_IN
  if (start < -EPS || end > wall.lengthIn + EPS) return false
  const hits = (run: RunKind) =>
    wall.items.some((item) => itemOccupiesRun(item, run) && item.offsetIn < end - EPS && item.offsetIn + item.widthIn > start + EPS)
  return !hits('lower') && !hits('upper')
}

function fridgeBayOffset(layout: Layout, wall: Wall, preferred?: number): number | null {
  if (preferred != null && fridgeBayFits(wall, preferred)) return snapInches(preferred)
  const lower = firstGapOffset(layout, wall, 'lower', FRIDGE_BAY_WIDTH_IN)
  if (fridgeBayFits(wall, lower)) return lower
  for (let offset = 0; offset <= wall.lengthIn - FRIDGE_BAY_WIDTH_IN + EPS; offset += 0.5) {
    if (fridgeBayFits(wall, offset)) return snapInches(offset)
  }
  return null
}

export function fridgeBayCanPlace(layout: Layout, wallId: string, offsetIn?: number): boolean {
  const wall = layout.walls.find((row) => row.id === wallId)
  if (!wall) return false
  return fridgeBayOffset(layout, wall, offsetIn) != null
}

/** Place FRIDGE36 centered in a 39" bay, with 24" WF330 cuts beside W362424. */
export function placeFridgeBay(layout: Layout, wallId: string, offsetIn?: number): Layout {
  const wall = layout.walls.find((row) => row.id === wallId)
  if (!wall) return layout
  const start = fridgeBayOffset(layout, wall, offsetIn)
  if (start == null) return layout
  const fridgeSku = getSku('FRIDGE36')
  const upperSku = getSku('W362424')
  const fridge: PlacedItem = {
    id: newId('item'),
    sku: 'FRIDGE36',
    run: 'lower',
    offsetIn: snapInches(start + FRIDGE_SIDE_FILLER_IN),
    widthIn: fridgeSku?.widthIn ?? 36,
    heightIn: fridgeSku?.heightIn ?? 70,
    depthIn: fridgeSku?.depthIn ?? 30,
  }
  const upper: PlacedItem = {
    id: newId('item'),
    sku: 'W362424',
    run: 'upper',
    offsetIn: snapInches(start + FRIDGE_SIDE_FILLER_IN),
    widthIn: upperSku?.widthIn ?? 36,
    heightIn: upperSku?.heightIn ?? 24,
    depthIn: upperSku?.depthIn ?? 24,
  }
  const left = fillerItem(layout, 'upper', start, FRIDGE_SIDE_FILLER_IN, FRIDGE_FILLER_HEIGHT_IN)
  const right = fillerItem(layout, 'upper', start + FRIDGE_SIDE_FILLER_IN + (upperSku?.widthIn ?? 36), FRIDGE_SIDE_FILLER_IN, FRIDGE_FILLER_HEIGHT_IN)
  return {
    ...layout,
    walls: layout.walls.map((row) => (row.id === wallId ? { ...row, items: [...row.items, fridge, left, upper, right] } : row)),
  }
}
