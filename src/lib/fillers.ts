import { getSku } from './catalog'
import { snapInches } from './inches'
import type { RunKind, UpperHeight } from './types'

export const STANDARD_FILLER_SKUS = [
  'WF330',
  'WF336',
  'WF342',
  'WF630',
  'WF636',
  'WF642',
  'TF1.5-96',
  'TF3-96',
  'TF6-96',
  'DWR3',
  'REP1.5-96',
  'REP3-96',
] as const

export const CUSTOM_FILLER_MIN = 0.5
export const CUSTOM_FILLER_MAX = 6

export interface FillerSpec {
  sku: string
  stockSku: string
  cutWidthIn: number
  stockWidthIn: number
  heightIn: number
  depthIn: number
  run: RunKind
  custom: boolean
  label: string
}

export function wallFillerSku(stockWidth: 3 | 6, upperHeight: UpperHeight): string {
  return `WF${stockWidth}${upperHeight}`
}

export function mapCutDownToStock(
  cutWidthIn: number,
  run: RunKind,
  upperHeight: UpperHeight,
  tall = false,
): { stockSku: string; stockWidthIn: number } {
  const cut = snapInches(cutWidthIn)
  if (tall) {
    if (cut <= 1.5) return { stockSku: 'TF1.5-96', stockWidthIn: 1.5 }
    if (cut <= 3) return { stockSku: 'TF3-96', stockWidthIn: 3 }
    return { stockSku: 'TF6-96', stockWidthIn: 6 }
  }
  if (run === 'upper') {
    if (cut <= 3) return { stockSku: wallFillerSku(3, upperHeight), stockWidthIn: 3 }
    return { stockSku: wallFillerSku(6, upperHeight), stockWidthIn: 6 }
  }
  if (cut <= 3) return { stockSku: 'WF330', stockWidthIn: 3 }
  return { stockSku: 'WF630', stockWidthIn: 6 }
}

export function isStandardFillerSku(sku: string): boolean {
  return (STANDARD_FILLER_SKUS as readonly string[]).includes(sku)
}

export function standardFillerSpec(sku: string, run: RunKind, upperHeight: UpperHeight): FillerSpec | null {
  const item = getSku(sku)
  if (!item || item.widthIn == null) return null
  const heightIn = sku.startsWith('TF')
    ? 96
    : sku.startsWith('WF')
      ? (run === 'lower' ? 30 : upperHeight)
      : item.heightIn ?? (run === 'upper' ? upperHeight : 30)
  const depthIn = item.depthIn ?? (sku.startsWith('REP') ? 24 : 0.75)
  return {
    sku,
    stockSku: sku,
    cutWidthIn: item.widthIn,
    stockWidthIn: item.widthIn,
    heightIn,
    depthIn,
    run: item.placement === 'upper' ? 'upper' : item.placement === 'both' ? run : 'lower',
    custom: false,
    label: `F ${item.widthIn}"`,
  }
}

export function customFillerSpec(
  cutWidthIn: number,
  run: RunKind,
  upperHeight: UpperHeight,
  tall = false,
): FillerSpec {
  const cut = snapInches(cutWidthIn)
  if (cut < CUSTOM_FILLER_MIN || cut > CUSTOM_FILLER_MAX) {
    throw new Error(`Custom filler width must be ${CUSTOM_FILLER_MIN}"–${CUSTOM_FILLER_MAX}"`)
  }
  const mapped = mapCutDownToStock(cut, run, upperHeight, tall)
  const stock = getSku(mapped.stockSku)
  return {
    sku: `CUT-${mapped.stockSku}`,
    stockSku: mapped.stockSku,
    cutWidthIn: cut,
    stockWidthIn: mapped.stockWidthIn,
    heightIn: tall ? 96 : run === 'upper' ? upperHeight : 30,
    depthIn: stock?.depthIn ?? 0.75,
    run,
    custom: true,
    label: `F ${cut}"`,
  }
}

/** Pick a standard SKU when the gap matches stock, otherwise a cut-down. */
export function fillerForGap(
  gapIn: number,
  run: RunKind,
  upperHeight: UpperHeight,
): FillerSpec | null {
  const gap = snapInches(gapIn)
  if (gap < CUSTOM_FILLER_MIN) return null
  if (run === 'upper') {
    if (gap === 3) return standardFillerSpec(wallFillerSku(3, upperHeight), run, upperHeight)
    if (gap === 6) return standardFillerSpec(wallFillerSku(6, upperHeight), run, upperHeight)
  } else {
    if (gap === 3) return standardFillerSpec('WF330', run, upperHeight)
    if (gap === 6) return standardFillerSpec('WF630', run, upperHeight)
  }
  const cut = Math.min(gap, CUSTOM_FILLER_MAX)
  return customFillerSpec(cut, run, upperHeight)
}

export function fillerCapNotice(gapIn: number): string | null {
  const gap = snapInches(gapIn)
  if (gap > CUSTOM_FILLER_MAX) {
    return `Gap is ${gap}"; fillers stop at 6". Fill again or add a cabinet.`
  }
  return null
}

export function fillerCutNote(spec: FillerSpec, wallName: string, run: RunKind): string {
  if (!spec.custom && spec.cutWidthIn === spec.stockWidthIn) {
    return `${spec.stockSku} — ${wallName} ${run}`
  }
  return `${spec.stockSku} — cut to ${spec.cutWidthIn}" for ${wallName} ${run}`
}
