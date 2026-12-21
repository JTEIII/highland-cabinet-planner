import { getSku } from './catalog'
import { formatInches } from './inches'
import { buildProjectOrder, buildRoomOrder } from './orderBom'
import type { BomRow, HouseProject, Layout, PlacedItem, ProjectBomRow } from './types'

function rowKey(sku: string, notes: string[]): string {
  return `${sku}::${notes.join('|')}`
}

function fillerNote(item: PlacedItem, wallName: string): string | null {
  if (item.stockSku && item.cutWidthIn != null && item.cutWidthIn !== (getSku(item.stockSku)?.widthIn ?? item.cutWidthIn)) {
    return `${item.stockSku} — cut to ${formatInches(item.cutWidthIn)} for ${wallName} ${item.run}`
  }
  if (item.sku.startsWith('CUT-') && item.stockSku && item.cutWidthIn != null) {
    return `${item.stockSku} — cut to ${formatInches(item.cutWidthIn)} for ${wallName} ${item.run}`
  }
  return null
}

export function isHighlandOrderRow(row: BomRow): boolean {
  const catalog = getSku(row.sku)
  return Boolean(catalog && !catalog.isSynthetic)
}

export function highlandOrderBom(rows: BomRow[]): BomRow[] {
  return rows.filter(isHighlandOrderRow)
}

export function applianceBom(rows: BomRow[]): BomRow[] {
  return rows.filter((row) => {
    const catalog = getSku(row.sku)
    return Boolean(catalog?.isSynthetic && catalog.isAppliance)
  })
}

export function bathFixtureBom(rows: BomRow[]): BomRow[] {
  return rows.filter((row) => {
    const catalog = getSku(row.sku)
    return Boolean(catalog?.isSynthetic && catalog.category === 'Bath Fixture')
  })
}

export function buildBom(layout: Layout): BomRow[] {
  const map = new Map<string, BomRow>()

  const add = (item: PlacedItem, wallName: string) => {
    const skuCode = item.stockSku ?? (item.sku.startsWith('CUT-') ? item.sku.slice(4) : item.sku)
    const catalog = getSku(skuCode)
    const note = fillerNote(item, wallName)
    const notes = note ? [note] : []
    const key = rowKey(skuCode, notes)
    const existing = map.get(key)
    if (existing) {
      existing.qty += 1
      return
    }
    map.set(key, {
      sku: skuCode,
      qty: 1,
      category: catalog?.category ?? (catalog?.isAppliance ? 'Appliance' : 'Other'),
      description: catalog?.description ?? item.label ?? skuCode,
      widthIn: item.cutWidthIn ?? catalog?.widthIn ?? item.widthIn,
      heightIn: catalog?.heightIn ?? item.heightIn,
      depthIn: catalog?.depthIn ?? item.depthIn,
      notes,
    })
  }

  for (const wall of layout.walls) {
    for (const item of wall.items) add(item, wall.name)
  }
  if (layout.island?.enabled) {
    for (const item of layout.island.items) add(item, layout.island.name)
  }

  return [...map.values()].sort((a, b) => a.sku.localeCompare(b.sku) || a.notes.join().localeCompare(b.notes.join()))
}

export function buildProjectBom(project: HouseProject): ProjectBomRow[] {
  return buildProjectOrder(project)
}

export function buildRoomBom(layout: Layout): ProjectBomRow[] {
  return buildRoomOrder(layout)
}

export type OrderCsvScope = 'house' | 'room'

function csvFilenamePart(value: string, fallback: string): string {
  const cleaned = value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
  return cleaned || fallback
}

export function orderListCsv(scope: OrderCsvScope, project: HouseProject, room: Layout): { filename: string; csv: string } {
  const base = csvFilenamePart(project.name || 'highland', 'highland')
  if (scope === 'room') {
    const roomPart = csvFilenamePart(room.name || 'room', 'room')
    return {
      filename: roomPart === base ? `${base}-current-room-bom.csv` : `${base}-${roomPart}-current-room-bom.csv`,
      csv: projectBomToCsv(buildRoomBom(room)),
    }
  }
  return {
    filename: `${base}-whole-house-bom.csv`,
    csv: projectBomToCsv(buildProjectBom(project)),
  }
}

export function orderListTsv(scope: OrderCsvScope, project: HouseProject, room: Layout): string {
  return scope === 'room' ? projectBomToTsv(buildRoomBom(room)) : projectBomToTsv(buildProjectBom(project))
}

const ORDER_CSV_HEADER = ['Finish', 'Portal SKU', 'Catalog SKU', 'Qty', 'Category', 'Description', 'Width', 'Height', 'Depth', 'Rooms', 'Notes']
const ORDER_TSV_HEADER = ['Finish', 'Portal SKU', 'Catalog SKU', 'Qty', 'Category', 'Description', 'W', 'H', 'D', 'Rooms', 'Notes']

export function projectBomToCsv(rows: ProjectBomRow[]): string {
  const lines = [ORDER_CSV_HEADER.join(',')]
  for (const row of rows) {
    const cells = [
      row.finish,
      row.portalSku,
      row.catalogSku,
      String(row.qty),
      row.category,
      row.description,
      row.widthIn == null ? '' : String(row.widthIn),
      row.heightIn == null ? '' : String(row.heightIn),
      row.depthIn == null ? '' : String(row.depthIn),
      row.roomBreakdown,
      row.notes.join('; '),
    ].map(csvEscape)
    lines.push(cells.join(','))
  }
  return lines.join('\n')
}

export function projectBomToTsv(rows: ProjectBomRow[]): string {
  const lines = [ORDER_TSV_HEADER.join('\t')]
  for (const row of rows) {
    lines.push(
      [
        row.finish,
        row.portalSku,
        row.catalogSku,
        String(row.qty),
        row.category,
        row.description,
        row.widthIn == null ? '' : String(row.widthIn),
        row.heightIn == null ? '' : String(row.heightIn),
        row.depthIn == null ? '' : String(row.depthIn),
        row.roomBreakdown,
        row.notes.join('; '),
      ].join('\t'),
    )
  }
  return lines.join('\n')
}

export function bomToCsv(rows: BomRow[]): string {
  const header = ['SKU', 'Qty', 'Category', 'Description', 'Width_in', 'Height_in', 'Depth_in', 'Notes']
  const lines = [header.join(',')]
  for (const row of rows) {
    const cells = [
      row.sku,
      String(row.qty),
      row.category,
      row.description,
      row.widthIn == null ? '' : String(row.widthIn),
      row.heightIn == null ? '' : String(row.heightIn),
      row.depthIn == null ? '' : String(row.depthIn),
      row.notes.join('; '),
    ].map(csvEscape)
    lines.push(cells.join(','))
  }
  return lines.join('\n')
}

export function bomToTsv(rows: BomRow[]): string {
  const header = ['SKU', 'Qty', 'Category', 'Description', 'W', 'H', 'D', 'Notes']
  const lines = [header.join('\t')]
  for (const row of rows) {
    lines.push(
      [
        row.sku,
        String(row.qty),
        row.category,
        row.description,
        row.widthIn == null ? '' : String(row.widthIn),
        row.heightIn == null ? '' : String(row.heightIn),
        row.depthIn == null ? '' : String(row.depthIn),
        row.notes.join('; '),
      ].join('\t'),
    )
  }
  return lines.join('\n')
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}
