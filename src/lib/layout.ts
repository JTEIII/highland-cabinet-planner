import { defaultRunFor, getSku, remapWallSkuHeight } from './catalog'
import { customFillerSpec, fillerForGap, standardFillerSpec } from './fillers'
import { firstGapOffset, largestGap } from './geometry'
import { newId } from './ids'
import { clamp, snapInches } from './inches'
import { applyUpperHeight } from './rooms'
import type { Layout, Opening, PlacedItem, RunKind, UpperHeight, Wall } from './types'

export function updateWall(layout: Layout, wallId: string, patch: (wall: Wall) => Wall): Layout {
  return { ...layout, walls: layout.walls.map((w) => (w.id === wallId ? patch(w) : w)) }
}

export function findItem(layout: Layout, wallId: string, itemId: string): { wall: Wall | null; item: PlacedItem | null } {
  if (wallId === 'island' && layout.island) {
    return { wall: null, item: layout.island.items.find((i) => i.id === itemId) ?? null }
  }
  const wall = layout.walls.find((w) => w.id === wallId) ?? null
  return { wall, item: wall?.items.find((i) => i.id === itemId) ?? null }
}

function dimsForSku(sku: string, layout: Layout): { widthIn: number; heightIn: number; depthIn: number; run: RunKind } {
  const catalog = getSku(sku)
  if (!catalog) {
    return { widthIn: 12, heightIn: layout.room.baseHeightIn, depthIn: 24, run: 'lower' }
  }
  const run = defaultRunFor(catalog)
  const heightIn =
    catalog.placement === 'upper'
      ? catalog.heightIn ?? layout.room.upperHeightIn
      : catalog.heightIn ?? (catalog.placement === 'both' ? layout.room.ceilingHeightIn : layout.room.baseHeightIn)
  return {
    widthIn: catalog.widthIn ?? 12,
    heightIn,
    depthIn: catalog.depthIn ?? (catalog.placement === 'upper' ? 12 : 24),
    run,
  }
}

export function placeSku(layout: Layout, wallId: string, sku: string, run?: RunKind, offsetIn?: number): Layout {
  const wall = layout.walls.find((w) => w.id === wallId)
  if (!wall) return layout
  let code = sku
  const catalog = getSku(sku)
  if (catalog?.placement === 'upper' && !catalog.isAppliance) {
    code = remapWallSkuHeight(sku, layout.room.upperHeightIn)
  }
  const dims = dimsForSku(code, layout)
  const useRun = run ?? dims.run
  const offset = offsetIn ?? firstGapOffset(layout, wall, useRun, dims.widthIn)
  const item: PlacedItem = {
    id: newId('item'),
    sku: code,
    run: useRun,
    offsetIn: snapInches(offset),
    widthIn: dims.widthIn,
    heightIn: dims.heightIn,
    depthIn: dims.depthIn,
  }
  if (catalog?.isCorner) {
    item.offsetIn = offset < wall.lengthIn / 2 ? 0 : snapInches(wall.lengthIn - item.widthIn)
  }
  return updateWall(layout, wallId, (w) => ({ ...w, items: [...w.items, item] }))
}

export function placeSkuOnIsland(layout: Layout, sku: string, offsetIn?: number): Layout {
  if (!layout.island?.enabled) return layout
  const catalog = getSku(sku)
  if (!catalog || catalog.placement === 'upper' || catalog.placement === 'none') return layout
  const dims = dimsForSku(sku, layout)
  const used = layout.island.items.reduce((sum, item) => sum + item.widthIn, 0)
  const widthIn = dims.widthIn
  const maxOffset = Math.max(0, layout.island.widthIn - widthIn)
  const item: PlacedItem = {
    id: newId('item'),
    sku,
    run: 'lower',
    offsetIn: clamp(snapInches(offsetIn ?? used), 0, maxOffset),
    widthIn,
    heightIn: dims.heightIn,
    depthIn: Math.min(dims.depthIn, layout.island.depthIn),
  }
  if (item.offsetIn + item.widthIn > layout.island.widthIn + 0.01) return layout
  return { ...layout, island: { ...layout.island, items: [...layout.island.items, item] } }
}

export function placeIslandFiller(layout: Layout, cutWidthIn: number, stockSku?: string): Layout {
  if (!layout.island?.enabled) return layout
  const spec = stockSku
    ? standardFillerSpec(stockSku, 'lower', layout.room.upperHeightIn)
    : customFillerSpec(cutWidthIn, 'lower', layout.room.upperHeightIn)
  if (!spec) return layout
  const used = layout.island.items.reduce((sum, item) => sum + item.widthIn, 0)
  if (used + spec.cutWidthIn > layout.island.widthIn + 0.01) return layout
  const item: PlacedItem = {
    id: newId('item'),
    sku: spec.custom ? spec.sku : spec.stockSku,
    run: 'lower',
    offsetIn: snapInches(Math.min(used, Math.max(0, layout.island.widthIn - spec.cutWidthIn))),
    widthIn: spec.cutWidthIn,
    heightIn: spec.heightIn,
    depthIn: spec.depthIn,
    stockSku: spec.stockSku,
    cutWidthIn: spec.cutWidthIn,
    label: spec.label,
  }
  return { ...layout, island: { ...layout.island, items: [...layout.island.items, item] } }
}

export function placeStandardFiller(layout: Layout, wallId: string, sku: string, run: RunKind): Layout {
  const wall = layout.walls.find((w) => w.id === wallId)
  if (!wall) return layout
  const spec = standardFillerSpec(sku, run, layout.room.upperHeightIn)
  if (!spec) return layout
  const item: PlacedItem = {
    id: newId('item'),
    sku: spec.sku,
    run: spec.run,
    offsetIn: firstGapOffset(layout, wall, spec.run, spec.cutWidthIn),
    widthIn: spec.cutWidthIn,
    heightIn: spec.heightIn,
    depthIn: spec.depthIn,
    stockSku: spec.stockSku,
    cutWidthIn: spec.cutWidthIn,
    label: spec.label,
  }
  return updateWall(layout, wallId, (w) => ({ ...w, items: [...w.items, item] }))
}

export function placeCustomFiller(layout: Layout, wallId: string, cutWidthIn: number, run: RunKind): Layout {
  const wall = layout.walls.find((w) => w.id === wallId)
  if (!wall) return layout
  const spec = customFillerSpec(cutWidthIn, run, layout.room.upperHeightIn)
  const item: PlacedItem = {
    id: newId('item'),
    sku: spec.sku,
    run,
    offsetIn: firstGapOffset(layout, wall, run, spec.cutWidthIn),
    widthIn: spec.cutWidthIn,
    heightIn: spec.heightIn,
    depthIn: spec.depthIn,
    stockSku: spec.stockSku,
    cutWidthIn: spec.cutWidthIn,
    label: spec.label,
  }
  return updateWall(layout, wallId, (w) => ({ ...w, items: [...w.items, item] }))
}

export function fillIslandGap(layout: Layout): Layout {
  if (!layout.island?.enabled) return layout
  const used = layout.island.items.reduce((sum, item) => sum + item.widthIn, 0)
  const gap = snapInches(layout.island.widthIn - used)
  if (gap < 0.5) return layout
  const spec = fillerForGap(gap, 'lower', layout.room.upperHeightIn)
  if (!spec) return layout
  if (used + spec.cutWidthIn > layout.island.widthIn + 0.01) return layout
  const item: PlacedItem = {
    id: newId('item'),
    sku: spec.custom ? spec.sku : spec.stockSku,
    run: 'lower',
    offsetIn: snapInches(Math.min(used, Math.max(0, layout.island.widthIn - spec.cutWidthIn))),
    widthIn: spec.cutWidthIn,
    heightIn: spec.heightIn,
    depthIn: spec.depthIn,
    stockSku: spec.stockSku,
    cutWidthIn: spec.cutWidthIn,
    label: spec.label,
  }
  return { ...layout, island: { ...layout.island, items: [...layout.island.items, item] } }
}

export function fillRemainingGap(layout: Layout, wallId: string, run: RunKind): Layout {
  const wall = layout.walls.find((w) => w.id === wallId)
  if (!wall) return layout
  const gap = largestGap(layout, wall, run)
  const width = gap?.widthIn ?? 0
  if (!gap || width < 0.5) return layout
  const spec = fillerForGap(width, run, layout.room.upperHeightIn)
  if (!spec) return layout
  const item: PlacedItem = {
    id: newId('item'),
    sku: spec.custom ? spec.sku : spec.stockSku,
    run,
    offsetIn: gap?.offsetIn ?? firstGapOffset(layout, wall, run, spec.cutWidthIn),
    widthIn: spec.cutWidthIn,
    heightIn: spec.heightIn,
    depthIn: spec.depthIn,
    stockSku: spec.stockSku,
    cutWidthIn: spec.cutWidthIn,
    label: spec.label,
  }
  return updateWall(layout, wallId, (w) => ({ ...w, items: [...w.items, item] }))
}

function hostLength(layout: Layout, wallId: string): number {
  if (wallId === 'island') return layout.island?.widthIn ?? 0
  return layout.walls.find((w) => w.id === wallId)?.lengthIn ?? 0
}

function mapHostItems(layout: Layout, wallId: string, map: (item: PlacedItem, lengthIn: number) => PlacedItem): Layout {
  const lengthIn = hostLength(layout, wallId)
  if (wallId === 'island' && layout.island) {
    return { ...layout, island: { ...layout.island, items: layout.island.items.map((item) => map(item, lengthIn)) } }
  }
  return updateWall(layout, wallId, (wall) => ({ ...wall, items: wall.items.map((item) => map(item, lengthIn)) }))
}

export function moveItem(layout: Layout, wallId: string, itemId: string, deltaIn: number): Layout {
  return mapHostItems(layout, wallId, (item, lengthIn) => {
    if (item.id !== itemId) return item
    const next = clamp(snapInches(item.offsetIn + deltaIn), 0, Math.max(0, lengthIn - item.widthIn))
    return { ...item, offsetIn: next }
  })
}

export function setItemEndPanel(
  layout: Layout,
  wallId: string,
  itemId: string,
  side: 'left' | 'right',
  enabled: boolean,
): Layout {
  return mapHostItems(layout, wallId, (item) => {
    if (item.id !== itemId) return item
    const next = { ...item }
    if (side === 'left') {
      if (enabled) next.endPanelLeft = true
      else delete next.endPanelLeft
    } else if (enabled) next.endPanelRight = true
    else delete next.endPanelRight
    return next
  })
}

export function setIslandBackPanel(layout: Layout, enabled: boolean): Layout {
  if (!layout.island) return layout
  const island = { ...layout.island }
  if (enabled) island.backPanel = true
  else delete island.backPanel
  return { ...layout, island }
}

export function setItemOffset(layout: Layout, wallId: string, itemId: string, offsetIn: number): Layout {
  return mapHostItems(layout, wallId, (item, lengthIn) => {
    if (item.id !== itemId) return item
    return { ...item, offsetIn: clamp(snapInches(offsetIn), 0, Math.max(0, lengthIn - item.widthIn)) }
  })
}

export function setCustomFillerWidth(layout: Layout, wallId: string, itemId: string, cutWidthIn: number): Layout {
  return mapHostItems(layout, wallId, (item) => {
    if (item.id !== itemId) return item
    const tall = Boolean(item.stockSku?.startsWith('TF') || item.sku.includes('TF') || item.heightIn >= 84)
    const spec = customFillerSpec(cutWidthIn, item.run, layout.room.upperHeightIn, tall)
    return {
      ...item,
      sku: spec.sku,
      widthIn: spec.cutWidthIn,
      heightIn: spec.heightIn,
      depthIn: spec.depthIn,
      stockSku: spec.stockSku,
      cutWidthIn: spec.cutWidthIn,
      label: spec.label,
    }
  })
}

export function swapItemSku(layout: Layout, wallId: string, itemId: string, sku: string): Layout {
  const catalog = getSku(sku)
  if (!catalog) return layout
  return mapHostItems(layout, wallId, (item) => {
    if (item.id !== itemId) return item
    const dims = dimsForSku(sku, layout)
    return {
      ...item,
      sku,
      widthIn: dims.widthIn,
      heightIn: dims.heightIn,
      depthIn: dims.depthIn,
      run: catalog.placement === 'both' ? item.run : dims.run,
      stockSku: undefined,
      cutWidthIn: undefined,
      label: undefined,
    }
  })
}

export function duplicateItem(layout: Layout, wallId: string, itemId: string): Layout {
  const wall = layout.walls.find((w) => w.id === wallId)
  const item = wall?.items.find((i) => i.id === itemId)
  if (!wall || !item) return layout
  const copy: PlacedItem = {
    ...item,
    id: newId('item'),
    offsetIn: firstGapOffset(layout, wall, item.run, item.widthIn),
  }
  return updateWall(layout, wallId, (w) => ({ ...w, items: [...w.items, copy] }))
}

export function deleteItem(layout: Layout, wallId: string, itemId: string): Layout {
  if (wallId === 'island' && layout.island) {
    return { ...layout, island: { ...layout.island, items: layout.island.items.filter((i) => i.id !== itemId) } }
  }
  return updateWall(layout, wallId, (wall) => ({ ...wall, items: wall.items.filter((i) => i.id !== itemId) }))
}

function clampOpening(wall: Wall, opening: Opening): Opening {
  const widthIn = Math.min(Math.max(opening.widthIn, 0.5), wall.lengthIn)
  const maxOffset = Math.max(0, wall.lengthIn - widthIn)
  return {
    ...opening,
    widthIn,
    offsetIn: clamp(snapInches(opening.offsetIn), 0, maxOffset),
  }
}

export function addOpening(layout: Layout, wallId: string, opening: Omit<Opening, 'id'>): Layout {
  return updateWall(layout, wallId, (wall) => ({
    ...wall,
    openings: [...wall.openings, clampOpening(wall, { ...opening, id: newId('open') })],
  }))
}

export function updateOpening(layout: Layout, wallId: string, openingId: string, patch: Partial<Opening>): Layout {
  return updateWall(layout, wallId, (wall) => ({
    ...wall,
    openings: wall.openings.map((o) => (o.id === openingId ? clampOpening(wall, { ...o, ...patch, id: o.id }) : o)),
  }))
}

export function removeOpening(layout: Layout, wallId: string, openingId: string): Layout {
  return updateWall(layout, wallId, (wall) => ({
    ...wall,
    openings: wall.openings.filter((o) => o.id !== openingId),
  }))
}

export function switchUpperHeight(layout: Layout, upperHeightIn: UpperHeight): Layout {
  const next = applyUpperHeight(layout, upperHeightIn)
  return {
    ...next,
    walls: next.walls.map((wall) => ({
      ...wall,
      items: wall.items.map((item) => {
        const catalog = getSku(item.stockSku ?? item.sku)
        if (item.run === 'upper' && item.heightIn === 24 && (item.stockSku === 'WF330' || item.sku === 'CUT-WF330')) {
          return item
        }
        if (item.run === 'upper' && (item.stockSku?.startsWith('WF') || item.sku.startsWith('WF'))) {
          const stock = (item.stockSku ?? item.sku).replace(/WF([36])(30|36|42)/, `WF$1${upperHeightIn}`)
          return {
            ...item,
            sku: item.sku.startsWith('CUT-') ? `CUT-${stock}` : stock,
            stockSku: stock,
            heightIn: upperHeightIn,
          }
        }
        if (catalog?.placement === 'upper' && !catalog.isAppliance && !catalog.isFiller) {
          const remapped = remapWallSkuHeight(item.sku, upperHeightIn)
          const nextSku = getSku(remapped)
          return {
            ...item,
            sku: remapped,
            heightIn: nextSku?.heightIn ?? upperHeightIn,
          }
        }
        return item
      }),
    })),
  }
}
