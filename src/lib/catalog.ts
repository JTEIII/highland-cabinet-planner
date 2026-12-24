import { CATALOG_RECORDS, type CatalogRecord } from './catalog-data'
import type { CatalogItem, PickerTab, Placement } from './types'

export const CATALOG_SKU_COUNT = 205

export const APPLIANCE_CODES = [
  'RANGE30',
  'DW24',
  'FRIDGE36',
  'OTR30',
  'HOOD30',
  'HOOD36',
  'SINK30',
  'SINK36',
] as const

export const BATH_FIXTURE_CODES = ['TOILET', 'TUB60', 'TUB30', 'SHOWER36', 'SHOWER60'] as const

export type BathFixtureCode = (typeof BATH_FIXTURE_CODES)[number]

const BATH_FIXTURE_SET = new Set<string>(BATH_FIXTURE_CODES)

const APPLIANCE_RECORDS: CatalogRecord[] = [
  {
    code: 'RANGE30',
    category: 'Appliance',
    widthIn: 30,
    heightIn: 36,
    depthIn: 26,
    description: 'Range, 30 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Standard appliance footprint',
  },
  {
    code: 'DW24',
    category: 'Appliance',
    widthIn: 24,
    heightIn: 34.5,
    depthIn: 24,
    description: 'Dishwasher, 24 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Standard appliance footprint',
  },
  {
    code: 'FRIDGE36',
    category: 'Appliance',
    widthIn: 36,
    heightIn: 70,
    depthIn: 30,
    description: 'Refrigerator, 36 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Standard appliance footprint',
  },
  {
    code: 'OTR30',
    category: 'Appliance',
    widthIn: 30,
    heightIn: 17,
    depthIn: 16,
    description: 'Over-the-range microwave, 30 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Needs 18 in clearance above cooktop',
  },
  {
    code: 'HOOD30',
    category: 'Appliance',
    widthIn: 30,
    heightIn: 24,
    depthIn: 20,
    description: 'Range hood, 30 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Needs 24 in clearance above cooktop',
  },
  {
    code: 'HOOD36',
    category: 'Appliance',
    widthIn: 36,
    heightIn: 24,
    depthIn: 20,
    description: 'Range hood, 36 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Needs 24 in clearance above cooktop',
  },
  {
    code: 'SINK30',
    category: 'Appliance',
    widthIn: 30,
    heightIn: 8,
    depthIn: 18,
    description: 'Sink, 30 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Shown on sink bases',
  },
  {
    code: 'SINK36',
    category: 'Appliance',
    widthIn: 33,
    heightIn: 8,
    depthIn: 18,
    description: 'Sink, 36 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Shown on sink bases',
  },
]

const BATH_FIXTURE_RECORDS: CatalogRecord[] = [
  {
    code: 'TOILET',
    category: 'Bath Fixture',
    widthIn: 18,
    heightIn: 30,
    depthIn: 28,
    description: 'Toilet, 18 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: 'Standard toilet footprint, not a Highland SKU',
  },
  {
    code: 'TUB60',
    category: 'Bath Fixture',
    widthIn: 60,
    heightIn: 18,
    depthIn: 30,
    description: 'Bathtub, 60 in lengthwise',
    catalogPage: 0,
    pdfPage: 0,
    notes: '5 ft tub along the wall, not a Highland SKU',
  },
  {
    code: 'TUB30',
    category: 'Bath Fixture',
    widthIn: 30,
    heightIn: 18,
    depthIn: 60,
    description: 'Alcove bathtub, 30 in end-on',
    catalogPage: 0,
    pdfPage: 0,
    notes: '5 ft alcove tub end-on along a wet wall, not a Highland SKU',
  },
  {
    code: 'SHOWER36',
    category: 'Bath Fixture',
    widthIn: 36,
    heightIn: 80,
    depthIn: 36,
    description: 'Walk-in shower, 36 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: '3 ft by 3 ft walk-in shower, not a Highland SKU',
  },
  {
    code: 'SHOWER60',
    category: 'Bath Fixture',
    widthIn: 60,
    heightIn: 80,
    depthIn: 32,
    description: 'Walk-in shower, 60 in',
    catalogPage: 0,
    pdfPage: 0,
    notes: '5 ft walk-in shower, not a Highland SKU',
  },
]

function pickerTabFor(category: string, code: string): PickerTab {
  if (category === 'Appliance') return 'Appliances'
  if (category === 'Bath Fixture') return 'Bath Fixtures'
  if (category === 'Base - Drawer') return 'Drawer Base'
  if (category === 'Base - Sink' && code !== 'CSB42') return 'Sink Base'
  if (
    category.includes('Corner') ||
    category.includes('Lazy Susan') ||
    category.includes('Easy Reach') ||
    code === 'CSB42'
  ) {
    return 'Corner'
  }
  if (category === 'Wall - Refrigerator') return 'Fridge Wall'
  if (category.startsWith('Wall')) return 'Wall'
  if (category.startsWith('Tall')) return 'Tall'
  if (category.startsWith('Vanity')) return 'Vanity'
  if (
    category.startsWith('Filler') ||
    category.startsWith('Panel') ||
    category.startsWith('False Door') ||
    category.startsWith('Moulding') ||
    category.startsWith('Accessory')
  ) {
    return 'Fillers & Panels'
  }
  return 'Base'
}

function placementFor(category: string, code: string): Placement {
  if (code === 'SINK30' || code === 'SINK36') return 'lower'
  if (code === 'OTR30' || code === 'HOOD30' || code === 'HOOD36') return 'upper'
  if (code === 'RANGE30' || code === 'DW24' || code === 'FRIDGE36') return 'lower'
  if (BATH_FIXTURE_SET.has(code)) return 'lower'
  if (category.startsWith('Tall') || category === 'Vanity - Linen') return 'both'
  if (category.startsWith('Wall')) return 'upper'
  if (category.startsWith('Vanity') && category !== 'Vanity - Towel') return 'lower'
  if (category === 'Vanity - Towel') return 'upper'
  if (category.startsWith('Base')) return 'lower'
  if (category === 'Filler - Wall') return 'upper'
  if (category === 'Filler - Tall' || category === 'Panel - Dishwasher Return') return 'lower'
  if (category === 'Panel - Refrigerator') return 'both'
  return 'none'
}

function isCornerCategory(category: string, code: string): boolean {
  return (
    category.includes('Corner') ||
    category.includes('Lazy Susan') ||
    category.includes('Easy Reach') ||
    code === 'CSB42'
  )
}

/** How far a corner unit occupies along the adjacent wall. */
export function cornerAlongAdjacent(code: string, category: string, widthIn: number | null): number | null {
  if (!isCornerCategory(category, code) || widthIn == null) return null
  if (code.startsWith('BLS')) return widthIn
  if (code.startsWith('BBC')) return 24
  if (code === 'CSB42') return 42
  if (code.startsWith('WDC27')) return 27
  if (code.startsWith('WDC')) return 24
  if (code.startsWith('WLS')) return 24
  if (code.startsWith('WBC')) return 12
  return widthIn
}

function decorate(record: CatalogRecord, synthetic: boolean): CatalogItem {
  const category = record.category
  return {
    ...record,
    pickerTab: pickerTabFor(category, record.code),
    placement: placementFor(category, record.code),
    isCorner: isCornerCategory(category, record.code),
    isFiller: category.startsWith('Filler') || record.code === 'DWR3',
    isPanel: category.startsWith('Panel') || category.startsWith('False Door') || category.startsWith('Moulding'),
    isAppliance: category === 'Appliance',
    isSynthetic: synthetic,
    cornerAlongAdjacentIn: cornerAlongAdjacent(record.code, category, record.widthIn),
  }
}

export const HIGHLAND_CATALOG: CatalogItem[] = CATALOG_RECORDS.map((r) => decorate(r, false))
export const APPLIANCE_CATALOG: CatalogItem[] = APPLIANCE_RECORDS.map((r) => decorate(r, true))
export const BATH_FIXTURE_CATALOG: CatalogItem[] = BATH_FIXTURE_RECORDS.map((r) => decorate(r, true))
export const ALL_PLACEABLE: CatalogItem[] = [...HIGHLAND_CATALOG, ...APPLIANCE_CATALOG, ...BATH_FIXTURE_CATALOG]

export function isBathFixtureSku(code: string): boolean {
  return BATH_FIXTURE_SET.has(code)
}

const BY_CODE = new Map(ALL_PLACEABLE.map((item) => [item.code, item]))

export function getSku(code: string): CatalogItem | undefined {
  if (code.startsWith('CUT-')) return BY_CODE.get(code.slice(4))
  return BY_CODE.get(code)
}

export function requireSku(code: string): CatalogItem {
  const item = BY_CODE.get(code)
  if (!item) throw new Error(`Unknown SKU: ${code}`)
  return item
}

export function searchCatalog(query: string, tab: PickerTab | 'All'): CatalogItem[] {
  const q = query.trim().toLowerCase()
  return ALL_PLACEABLE.filter((item) => {
    if (tab !== 'All' && item.pickerTab !== tab) return false
    if (!q) return true
    return (
      item.code.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    )
  })
}

export function skuDimsLabel(item: CatalogItem): string {
  const w = item.widthIn == null ? '—' : String(item.widthIn)
  const h = item.heightIn == null ? '—' : String(item.heightIn)
  const d = item.depthIn == null ? '—' : String(item.depthIn)
  return `${w} × ${h} × ${d} in`
}

export function defaultRunFor(item: CatalogItem): 'lower' | 'upper' {
  if (item.placement === 'upper') return 'upper'
  return 'lower'
}

export function occupiesRun(item: CatalogItem, run: 'lower' | 'upper'): boolean {
  if (item.placement === 'both') return true
  if (item.placement === 'none') return false
  return item.placement === run
}

const STANDARD_WALL_HEIGHTS = new Set([30, 36, 42])

/** Remap only full-height wall cabinets. Bridge, fridge-wall, and appliance SKUs stay as ordered. */
export function remapWallSkuHeight(code: string, upperHeight: 30 | 36 | 42): string {
  const item = getSku(code)
  if (!item || item.placement !== 'upper' || item.isAppliance || item.isFiller) return code
  if (item.category === 'Wall - Refrigerator') return code
  if (item.heightIn == null || !STANDARD_WALL_HEIGHTS.has(item.heightIn)) return code
  if (item.heightIn === upperHeight) return code
  const next = code.replace(new RegExp(`${item.heightIn}$`), String(upperHeight))
  const remapped = getSku(next)
  if (next !== code && remapped && remapped.heightIn === upperHeight) return next
  return code
}

export function isBridgeOrFridgeWall(code: string): boolean {
  const item = getSku(code)
  if (!item) return false
  if (item.category === 'Wall - Refrigerator') return true
  return item.placement === 'upper' && item.heightIn != null && item.heightIn < 30
}
