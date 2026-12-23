import { getSku } from './catalog'
import { formatInches, snapInches } from './inches'
import type { Finish, Layout, PlacedItem, RunKind } from './types'
import { finishForRun } from './finishes'

export const SAW_KERF_IN = 0.125

export type FillerHeight = 30 | 36 | 42 | 96

export interface FillerCut {
  widthIn: number
  heightIn: FillerHeight
  finish: Finish
  roomId: string
  roomName: string
  wallName: string
  run: RunKind
  stockSku?: string
}

export const MAX_STOCK_FILLER_WIDTH_IN = 6
export const OVERSIZE_FILLER_NOTE = 'Exceeds 6" max stock filler width — split into multiple pieces'

export interface PackedFillerPiece {
  stockSku: string
  stockWidthIn: number
  heightIn: FillerHeight
  finish: Finish
  cuts: FillerCut[]
  note: string
  roomId: string
  roomName: string
}

interface Bin {
  widthIn: number
  cuts: FillerCut[]
}

const EPS = 1e-6

export function isCutFiller(item: PlacedItem): boolean {
  if (item.sku.startsWith('CUT-')) return true
  if (item.cutWidthIn == null || !item.stockSku) return false
  const stockWidth = getSku(item.stockSku)?.widthIn
  if (stockWidth == null) return true
  return item.cutWidthIn + 0.01 < stockWidth
}

function stockCodeOf(item: PlacedItem): string {
  if (item.stockSku) return item.stockSku
  return item.sku.startsWith('CUT-') ? item.sku.slice(4) : item.sku
}

function wallFillerHeight(stockSku: string): FillerHeight | null {
  if (stockSku === 'WF330' || stockSku === 'WF630') return 30
  if (stockSku === 'WF336' || stockSku === 'WF636') return 36
  if (stockSku === 'WF342' || stockSku === 'WF642') return 42
  return null
}

export function fillerHeightOf(item: PlacedItem, layout: Layout): FillerHeight | null {
  const stockSku = stockCodeOf(item)
  if (stockSku.startsWith('TF') || item.heightIn >= 84) return 96
  if (item.heightIn === 30 || item.heightIn === 36 || item.heightIn === 42) return item.heightIn
  // 24" over-fridge cuts are ripped from 30" WF330 / WF630 stock.
  if (item.heightIn === 24 && (stockSku === 'WF330' || stockSku === 'WF630')) return 30
  const fromStock = wallFillerHeight(stockSku)
  if (fromStock) return fromStock
  if (item.run === 'upper') {
    const upper = layout.room.upperHeightIn
    return upper === 30 || upper === 36 || upper === 42 ? upper : null
  }
  return 30
}

export function stockWidthsForHeight(heightIn: FillerHeight): number[] {
  return heightIn === 96 ? [1.5, 3, 6] : [3, 6]
}

export function stockSkuForFiller(heightIn: FillerHeight, stockWidthIn: number): string {
  if (heightIn === 96) {
    if (stockWidthIn <= 1.5) return 'TF1.5-96'
    if (stockWidthIn <= 3) return 'TF3-96'
    return 'TF6-96'
  }
  const width = stockWidthIn <= 3 ? 3 : 6
  return `WF${width}${heightIn}`
}

function cutsFit(widths: number[], stockWidthIn: number): boolean {
  if (widths.length === 0) return true
  if (widths.some((width) => width - stockWidthIn > EPS)) return false
  const used = widths.reduce((sum, width) => sum + width, 0) + SAW_KERF_IN * (widths.length - 1)
  return used <= stockWidthIn + EPS
}

function binFits(bin: Bin, cut: FillerCut): boolean {
  return cutsFit([...bin.cuts.map((row) => row.widthIn), cut.widthIn], bin.widthIn)
}

function usedWidth(bin: Bin): number {
  if (bin.cuts.length === 0) return 0
  return bin.cuts.reduce((sum, cut) => sum + cut.widthIn, 0) + SAW_KERF_IN * (bin.cuts.length - 1)
}

function scoreBins(bins: Bin[]): { pieces: number; wide: number } {
  return {
    pieces: bins.length,
    wide: bins.reduce((sum, bin) => sum + bin.widthIn, 0),
  }
}

function better(next: { pieces: number; wide: number }, best: { pieces: number; wide: number } | null): boolean {
  if (!best) return true
  if (next.pieces !== best.pieces) return next.pieces < best.pieces
  return next.wide < best.wide - EPS
}

function cloneBins(bins: Bin[]): Bin[] {
  return bins.map((bin) => ({ widthIn: bin.widthIn, cuts: [...bin.cuts] }))
}

function packExact(cuts: FillerCut[], widths: number[]): Bin[] | null {
  const ordered = [...cuts].sort((a, b) => b.widthIn - a.widthIn || a.wallName.localeCompare(b.wallName))
  let best: Bin[] | null = null
  let bestScore: { pieces: number; wide: number } | null = null
  let nodes = 0
  const budget = 250_000

  const search = (index: number, bins: Bin[]) => {
    nodes += 1
    if (nodes > budget) return
    if (bestScore && bins.length > bestScore.pieces) return
    if (index >= ordered.length) {
      const score = scoreBins(bins)
      if (better(score, bestScore)) {
        bestScore = score
        best = cloneBins(bins)
      }
      return
    }
    const cut = ordered[index]
    const seen = new Set<string>()
    for (let i = 0; i < bins.length; i++) {
      const bin = bins[i]
      const key = `${bin.widthIn}:${snapInches(bin.widthIn - usedWidth(bin))}:${bin.cuts.length}`
      if (seen.has(key)) continue
      if (!binFits(bin, cut)) continue
      seen.add(key)
      bin.cuts.push(cut)
      search(index + 1, bins)
      bin.cuts.pop()
      if (nodes > budget) return
    }
    for (const width of widths) {
      if (cut.widthIn - width > EPS) continue
      bins.push({ widthIn: width, cuts: [cut] })
      search(index + 1, bins)
      bins.pop()
      if (nodes > budget) return
    }
  }

  search(0, [])
  return best
}

function greedyPack(cuts: FillerCut[], openWidth: number | null, widths: number[]): Bin[] {
  const ordered = [...cuts].sort((a, b) => b.widthIn - a.widthIn)
  const bins: Bin[] = []
  for (const cut of ordered) {
    const existing = bins.find((bin) => binFits(bin, cut))
    if (existing) {
      existing.cuts.push(cut)
      continue
    }
    const width = openWidth && cut.widthIn <= openWidth + EPS
      ? openWidth
      : widths.find((candidate) => cut.widthIn <= candidate + EPS) ?? widths[widths.length - 1]
    bins.push({ widthIn: width, cuts: [cut] })
  }
  return bins
}

function packHeuristic(cuts: FillerCut[], widths: number[]): Bin[] {
  let best = greedyPack(cuts, null, widths)
  let bestScore = scoreBins(best)
  for (const width of widths) {
    const candidate = greedyPack(cuts, width, widths)
    const score = scoreBins(candidate)
    if (better(score, bestScore)) {
      best = candidate
      bestScore = score
    }
  }
  return best
}

function ripNote(piece: { stockSku: string; cuts: FillerCut[] }): string {
  const parts = piece.cuts.map((cut) => `${formatInches(cut.widthIn)} ${cut.roomName} · ${cut.wallName} ${cut.run}`)
  return `Rip ${piece.stockSku}: ${parts.join('; ')} · 1/8" kerf`
}

function attributeRoom(cuts: FillerCut[]): { roomId: string; roomName: string } {
  const totals = new Map<string, { roomName: string; width: number }>()
  for (const cut of cuts) {
    const current = totals.get(cut.roomId)
    totals.set(cut.roomId, { roomName: cut.roomName, width: (current?.width ?? 0) + cut.widthIn })
  }
  let winner = cuts[0]
  let best = -1
  for (const cut of cuts) {
    const width = totals.get(cut.roomId)?.width ?? 0
    if (width > best) {
      best = width
      winner = cut
    }
  }
  return { roomId: winner.roomId, roomName: winner.roomName }
}

export function consolidateFillerCuts(cuts: FillerCut[]): PackedFillerPiece[] {
  const groups = new Map<string, FillerCut[]>()
  for (const cut of cuts) {
    const key = `${cut.finish}::${cut.heightIn}`
    const list = groups.get(key) ?? []
    list.push({ ...cut, widthIn: snapInches(cut.widthIn) })
    groups.set(key, list)
  }

  const packed: PackedFillerPiece[] = []
  for (const group of groups.values()) {
    const heightIn = group[0].heightIn
    const finish = group[0].finish
    const oversized = group.filter((cut) => cut.widthIn - MAX_STOCK_FILLER_WIDTH_IN > EPS)
    const packable = group.filter((cut) => cut.widthIn - MAX_STOCK_FILLER_WIDTH_IN <= EPS)
    for (const cut of oversized) {
      packed.push({
        stockSku: cut.stockSku ?? stockSkuForFiller(heightIn, MAX_STOCK_FILLER_WIDTH_IN),
        stockWidthIn: cut.widthIn,
        heightIn,
        finish,
        cuts: [cut],
        note: OVERSIZE_FILLER_NOTE,
        roomId: cut.roomId,
        roomName: cut.roomName,
      })
    }
    if (packable.length === 0) continue
    const widths = stockWidthsForHeight(heightIn)
    const bins = (packable.length <= 14 ? packExact(packable, widths) : null) ?? packHeuristic(packable, widths)
    for (const bin of bins) {
      const stockSku = stockSkuForFiller(heightIn, bin.widthIn)
      const room = attributeRoom(bin.cuts)
      packed.push({
        stockSku,
        stockWidthIn: bin.widthIn,
        heightIn,
        finish,
        cuts: bin.cuts,
        note: ripNote({ stockSku, cuts: bin.cuts }),
        roomId: room.roomId,
        roomName: room.roomName,
      })
    }
  }

  return packed.sort((a, b) => a.finish.localeCompare(b.finish) || a.stockSku.localeCompare(b.stockSku) || a.note.localeCompare(b.note))
}

export function collectFillerCuts(layout: Layout): FillerCut[] {
  const cuts: FillerCut[] = []
  const add = (item: PlacedItem, wallName: string, island: boolean) => {
    if (!isCutFiller(item)) return
    const heightIn = fillerHeightOf(item, layout)
    if (!heightIn) return
    const widthIn = item.cutWidthIn ?? item.widthIn
    cuts.push({
      widthIn,
      heightIn,
      finish: finishForRun(layout, item.run, island),
      roomId: layout.id,
      roomName: layout.name,
      wallName,
      run: item.run,
      stockSku: item.stockSku ?? (item.sku.startsWith('CUT-') ? item.sku.slice(4) : item.sku),
    })
  }
  for (const wall of layout.walls) {
    for (const item of wall.items) add(item, wall.name, false)
  }
  if (layout.island?.enabled) {
    for (const item of layout.island.items) add(item, layout.island.name, true)
  }
  return cuts
}
