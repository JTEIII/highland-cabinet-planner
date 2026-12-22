import { getSku } from './catalog'
import { collectFillerCuts, consolidateFillerCuts, isCutFiller, type FillerCut } from './fillerConsolidation'
import { finishForRun } from './finishes'
import { formatInches } from './inches'
import { formatPortalSku } from './portalSku'
import type { Finish, HouseProject, Layout, PlacedItem, ProjectBomRow } from './types'

interface RoomQty {
  roomName: string
  qty: number
}

interface DraftRow {
  row: ProjectBomRow
  counts: Map<string, RoomQty>
}

function formatRoomBreakdown(counts: Map<string, RoomQty>): string {
  return [...counts.values()].map((entry) => `${entry.roomName} (${entry.qty})`).join(', ')
}

function catalogCode(item: PlacedItem): string {
  return item.stockSku ?? (item.sku.startsWith('CUT-') ? item.sku.slice(4) : item.sku)
}

function isHighlandItem(item: PlacedItem): boolean {
  const catalog = getSku(catalogCode(item))
  return Boolean(catalog && !catalog.isSynthetic)
}

function makeRow(
  catalogSku: string,
  qty: number,
  finish: Finish,
  notes: string[],
  roomId: string,
  roomName: string,
  dims?: { widthIn: number | null; heightIn: number | null; depthIn: number | null },
): DraftRow {
  const catalog = getSku(catalogSku)
  const counts = new Map<string, RoomQty>([[roomId, { roomName, qty }]])
  return {
    counts,
    row: {
      sku: catalogSku,
      catalogSku,
      portalSku: formatPortalSku(finish, catalogSku),
      qty,
      category: catalog?.category ?? 'Other',
      description: catalog?.description ?? catalogSku,
      widthIn: dims?.widthIn ?? catalog?.widthIn ?? null,
      heightIn: dims?.heightIn ?? catalog?.heightIn ?? null,
      depthIn: dims?.depthIn ?? catalog?.depthIn ?? null,
      notes,
      finish,
      rooms: [roomName],
      roomBreakdown: formatRoomBreakdown(counts),
    },
  }
}

function addDraft(map: Map<string, DraftRow>, key: string, draft: DraftRow): void {
  const existing = map.get(key)
  if (!existing) {
    map.set(key, draft)
    return
  }
  existing.row.qty += draft.row.qty
  for (const [roomId, qty] of draft.counts) {
    const current = existing.counts.get(roomId)
    existing.counts.set(roomId, { roomName: qty.roomName, qty: (current?.qty ?? 0) + qty.qty })
  }
  existing.row.rooms = [...existing.counts.values()].map((entry) => entry.roomName)
  existing.row.roomBreakdown = formatRoomBreakdown(existing.counts)
}

function addPlacedItem(
  map: Map<string, DraftRow>,
  layout: Layout,
  item: PlacedItem,
  wallName: string,
  island: boolean,
): void {
  if (!isHighlandItem(item) || isCutFiller(item)) return
  const catalogSku = catalogCode(item)
  const finish = finishForRun(layout, item.run, island)
  const catalog = getSku(catalogSku)
  const notes: string[] = []
  if (item.stockSku && item.cutWidthIn != null && item.cutWidthIn !== (catalog?.widthIn ?? item.cutWidthIn)) {
    notes.push(`${item.stockSku} — cut to ${formatInches(item.cutWidthIn)} for ${wallName} ${item.run}`)
  }
  const key = `${finish}::${catalogSku}::${notes.join('|')}`
  addDraft(
    map,
    key,
    makeRow(catalogSku, 1, finish, notes, layout.id, layout.name, {
      widthIn: catalog?.widthIn ?? item.widthIn,
      heightIn: catalog?.heightIn ?? item.heightIn,
      depthIn: catalog?.depthIn ?? item.depthIn,
    }),
  )
}

function addPackedFillers(map: Map<string, DraftRow>, cuts: FillerCut[]): void {
  for (const piece of consolidateFillerCuts(cuts)) {
    const key = `${piece.finish}::${piece.stockSku}::${piece.note}`
    addDraft(
      map,
      key,
      makeRow(piece.stockSku, 1, piece.finish, [piece.note], piece.roomId, piece.roomName, {
        widthIn: piece.stockWidthIn,
        heightIn: piece.heightIn,
        depthIn: getSku(piece.stockSku)?.depthIn ?? 0.75,
      }),
    )
  }
}

function addTrim(map: Map<string, DraftRow>, layout: Layout): void {
  for (const item of layout.trim ?? []) {
    const catalog = getSku(item.sku)
    if (!catalog || catalog.isSynthetic) continue
    const notes = item.note ? [item.note] : []
    const key = `${item.finish}::${item.sku}::trim::${notes.join('|')}`
    addDraft(
      map,
      key,
      makeRow(item.sku, item.qty, item.finish, notes, layout.id, layout.name),
    )
  }
}

function collectRoomCuts(layout: Layout): FillerCut[] {
  return collectFillerCuts(layout)
}

function rowsFromMap(map: Map<string, DraftRow>): ProjectBomRow[] {
  return [...map.values()]
    .map((entry) => entry.row)
    .sort((a, b) => a.finish.localeCompare(b.finish) || a.portalSku.localeCompare(b.portalSku) || a.notes.join().localeCompare(b.notes.join()))
}

function addRoomItems(map: Map<string, DraftRow>, layout: Layout): void {
  for (const wall of layout.walls) {
    for (const item of wall.items) addPlacedItem(map, layout, item, wall.name, false)
  }
  if (layout.island?.enabled) {
    for (const item of layout.island.items) addPlacedItem(map, layout, item, layout.island.name, true)
  }
  addTrim(map, layout)
}

export function buildRoomOrder(layout: Layout): ProjectBomRow[] {
  const map = new Map<string, DraftRow>()
  addRoomItems(map, layout)
  addPackedFillers(map, collectRoomCuts(layout))
  return rowsFromMap(map)
}

export function buildProjectOrder(project: HouseProject): ProjectBomRow[] {
  const map = new Map<string, DraftRow>()
  const cuts: FillerCut[] = []
  for (const room of project.rooms) {
    addRoomItems(map, room)
    cuts.push(...collectRoomCuts(room))
  }
  addPackedFillers(map, cuts)
  return rowsFromMap(map)
}

export interface ReviewLine {
  portalSku: string
  catalogSku: string
  qty: number
  finish: Finish
  dimensions: string
  notes: string
}

export interface ReviewCard {
  id: string
  roomId: string
  roomName: string
  title: string
  kind: 'wall' | 'island' | 'fillers'
  lines: ReviewLine[]
  note?: string
}

function dimsLabel(widthIn: number | null, heightIn: number | null, depthIn: number | null): string {
  return `${widthIn ?? '—'} × ${heightIn ?? '—'} × ${depthIn ?? '—'}`
}

function placedLine(layout: Layout, item: PlacedItem, island: boolean): ReviewLine | null {
  if (!isHighlandItem(item) || isCutFiller(item)) return null
  const catalogSku = catalogCode(item)
  const catalog = getSku(catalogSku)
  const finish = finishForRun(layout, item.run, island)
  if (catalog?.isFiller) return null
  return {
    portalSku: formatPortalSku(finish, catalogSku),
    catalogSku,
    qty: 1,
    finish,
    dimensions: dimsLabel(item.cutWidthIn ?? catalog?.widthIn ?? item.widthIn, catalog?.heightIn ?? item.heightIn, catalog?.depthIn ?? item.depthIn),
    notes: item.label ?? '',
  }
}

export function buildReviewCards(project: HouseProject, scope: 'house' | 'room', room: Layout): ReviewCard[] {
  const rooms = scope === 'house' ? project.rooms : [room]
  const cards: ReviewCard[] = []
  for (const layout of rooms) {
    for (const wall of layout.walls) {
      const lines = wall.items.map((item) => placedLine(layout, item, false)).filter((line): line is ReviewLine => Boolean(line))
      if (lines.length === 0) continue
      cards.push({
        id: `${layout.id}-${wall.id}`,
        roomId: layout.id,
        roomName: layout.name,
        title: wall.name,
        kind: 'wall',
        lines,
      })
    }
    if (layout.island?.enabled) {
      const lines = layout.island.items.map((item) => placedLine(layout, item, true)).filter((line): line is ReviewLine => Boolean(line))
      if (lines.length > 0) {
        cards.push({
          id: `${layout.id}-island`,
          roomId: layout.id,
          roomName: layout.name,
          title: layout.island.name || 'Island',
          kind: 'island',
          lines,
        })
      }
    }
    const order = buildRoomOrder(layout)
    const fillerLines = order
      .filter((row) => row.category.startsWith('Filler') || row.notes.some((note) => note.startsWith('Rip ')))
      .map((row) => ({
        portalSku: row.portalSku,
        catalogSku: row.catalogSku,
        qty: row.qty,
        finish: row.finish,
        dimensions: dimsLabel(row.widthIn, row.heightIn, row.depthIn),
        notes: row.notes.join('; '),
      }))
    const trimLines = order
      .filter((row) => row.category.startsWith('Panel') || row.category.startsWith('Moulding'))
      .map((row) => ({
        portalSku: row.portalSku,
        catalogSku: row.catalogSku,
        qty: row.qty,
        finish: row.finish,
        dimensions: dimsLabel(row.widthIn, row.heightIn, row.depthIn),
        notes: row.notes.join('; '),
      }))
    const crossRoom = scope === 'house' && consolidateFillerCuts(project.rooms.flatMap((entry) => collectFillerCuts(entry)))
      .some((piece) => piece.cuts.some((cut) => cut.roomId === layout.id) && new Set(piece.cuts.map((cut) => cut.roomId)).size > 1)
    const fillerCardLines = [...fillerLines, ...trimLines]
    if (fillerCardLines.length > 0) {
      cards.push({
        id: `${layout.id}-fillers`,
        roomId: layout.id,
        roomName: layout.name,
        title: 'Fillers & Trim',
        kind: 'fillers',
        lines: fillerCardLines,
        ...(crossRoom ? { note: 'Combined across rooms in the finish summary above' } : {}),
      })
    }
  }
  return cards
}

export interface FinishSummary {
  prefix: string
  finish: Finish
  skuCount: number
  pieceCount: number
}

export function summarizeOrderByFinish(rows: ProjectBomRow[]): FinishSummary[] {
  const map = new Map<string, FinishSummary>()
  for (const row of rows) {
    const prefix = `${row.portalSku.split('-').slice(0, 2).join('-')}-`
    const current = map.get(row.finish)
    if (!current) {
      map.set(row.finish, { prefix, finish: row.finish, skuCount: 1, pieceCount: row.qty })
      continue
    }
    current.pieceCount += row.qty
  }
  for (const summary of map.values()) {
    summary.skuCount = new Set(rows.filter((row) => row.finish === summary.finish).map((row) => row.portalSku)).size
  }
  return [...map.values()].sort((a, b) => a.prefix.localeCompare(b.prefix))
}
