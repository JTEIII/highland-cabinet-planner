import { applianceBom, buildBom, highlandOrderBom } from './bom'
import { APPLIANCE_CODES, getSku } from './catalog'
import { collectWarnings } from './collisions'
import { DEFAULT_ROOM } from './rooms'
import { createSampleLShape } from './sample'
import { buildShareUrl, decodeLayoutFromUrlOrToken, DEFAULT_SHARE_BASE_URL } from './shareLink'
import type { Layout, LayoutWarning } from './types'
import { layoutSkuCodes, validateLayout, type LayoutIssue } from './validateLayout'

export interface DarrylEncodeSuccess {
  ok: true
  url: string
  urlLength: number
  warnings: string[]
  wallSummary: { name: string; lengthIn: number; itemCount: number; openingCount: number }[]
  skuCount: number
  applianceCount: number
}

export interface DarrylDecodeSuccess {
  ok: true
  projectName: string
  roomType: string
  shape: string
  walls: { name: string; lengthIn: number; role: string }[]
  warnings: string[]
  partsList: { sku: string; qty: number; description: string }[]
  appliances: { sku: string; qty: number; description: string }[]
  layout: Layout
}

export interface DarrylFailure {
  ok: false
  error: string
  details?: string[]
}

export type DarrylEncodeResult = DarrylEncodeSuccess | DarrylFailure
export type DarrylDecodeResult = DarrylDecodeSuccess | DarrylFailure

function warningMessages(warnings: LayoutWarning[]): string[] {
  return warnings.filter((row) => row.severity !== 'info').map((row) => row.message)
}

function collisionErrors(warnings: LayoutWarning[]): string[] {
  return warnings.filter((row) => row.severity === 'error').map((row) => row.message)
}

function countAppliances(layout: Layout): number {
  const codes = new Set<string>(APPLIANCE_CODES)
  let count = 0
  const tally = (sku: string) => {
    if (codes.has(sku) || getSku(sku)?.isAppliance) count += 1
  }
  for (const wall of layout.walls) for (const item of wall.items) tally(item.sku)
  if (layout.island?.enabled) for (const item of layout.island.items) tally(item.sku)
  return count
}

function highlandSkuCount(layout: Layout): number {
  return layoutSkuCodes(layout).filter((sku) => {
    const item = getSku(sku)
    return Boolean(item && !item.isSynthetic)
  }).length
}

function shapeOf(layout: Layout): string {
  if (layout.island?.enabled) return 'island'
  return layout.preset
}

function roomTypeOf(layout: Layout): string {
  return layout.preset === 'bath-vanity' ? 'bath' : 'kitchen'
}

export function encodeDarrylLayout(input: unknown, baseUrl: string = DEFAULT_SHARE_BASE_URL): DarrylEncodeResult {
  const checked = validateLayout(input)
  if (!checked.ok) {
    return {
      ok: false,
      error: checked.issues[0]?.message ?? 'Layout failed validation',
      details: checked.issues.map((row: LayoutIssue) => row.message),
    }
  }
  const warnings = collectWarnings(checked.layout)
  const errors = collisionErrors(warnings)
  if (errors.length > 0) {
    return { ok: false, error: 'Layout failed collision, clearance, or bounds checks', details: errors }
  }
  const url = buildShareUrl(checked.layout, baseUrl)
  return {
    ok: true,
    url,
    urlLength: url.length,
    warnings: warningMessages(warnings),
    wallSummary: checked.layout.walls.map((wall) => ({
      name: wall.name,
      lengthIn: wall.lengthIn,
      itemCount: wall.items.length,
      openingCount: wall.openings.length,
    })),
    skuCount: highlandSkuCount(checked.layout),
    applianceCount: countAppliances(checked.layout),
  }
}

export function decodeDarrylLayout(input: string): DarrylDecodeResult {
  const decoded = decodeLayoutFromUrlOrToken(input)
  if (!decoded.ok) {
    return { ok: false, error: decoded.error.message, details: decoded.error.details }
  }
  const warnings = collectWarnings(decoded.layout)
  const bom = buildBom(decoded.layout)
  return {
    ok: true,
    projectName: decoded.layout.name,
    roomType: roomTypeOf(decoded.layout),
    shape: shapeOf(decoded.layout),
    walls: decoded.layout.walls.map((wall) => ({ name: wall.name, lengthIn: wall.lengthIn, role: wall.role })),
    warnings: warningMessages(warnings),
    partsList: highlandOrderBom(bom).map((row) => ({ sku: row.sku, qty: row.qty, description: row.description })),
    appliances: applianceBom(bom).map((row) => ({ sku: row.sku, qty: row.qty, description: row.description })),
    layout: decoded.layout,
  }
}

export function darrylSchemaExample(): Layout {
  const sample = createSampleLShape()
  return {
    ...sample,
    id: 'layout-example-l-shape',
    name: 'Example L-Shape Kitchen',
    walls: sample.walls.map((wall, wallIndex) => ({
      ...wall,
      id: `wall-${wallIndex + 1}`,
      items: wall.items.map((item, itemIndex) => ({ ...item, id: `item-${wallIndex + 1}-${itemIndex + 1}` })),
      openings: wall.openings.map((opening, openingIndex) => ({ ...opening, id: `open-${wallIndex + 1}-${openingIndex + 1}` })),
    })),
    room: { ...DEFAULT_ROOM, ...sample.room },
    island: {
      enabled: true,
      name: 'Island',
      xIn: 72,
      yIn: 68,
      widthIn: 84,
      depthIn: 36,
      rotationDeg: 90,
      items: [],
    },
  }
}
