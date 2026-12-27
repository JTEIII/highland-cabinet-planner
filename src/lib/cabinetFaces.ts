import { getSku } from './catalog'

export type FacePanelKind = 'door' | 'drawer' | 'false-front' | 'cutout' | 'open-shelf' | 'blind' | 'wine-grid'
export type PullSide = 'left' | 'right' | 'center' | 'top'
export type PullOrientation = 'vertical' | 'horizontal'
export type FaceCue = 'diagonal' | 'bifold' | 'angled'

export interface FacePull {
  side: PullSide
  orientation: PullOrientation
}

export interface FacePanel {
  kind: FacePanelKind
  x: number
  y: number
  w: number
  h: number
  pull?: FacePull
  cue?: FaceCue
}

export interface CabinetFaceLayout {
  sku: string
  widthIn: number
  heightIn: number
  panels: FacePanel[]
}

const GAP = 0.28
const EPS = 1e-6

function normalizeSku(sku: string): string {
  return sku.startsWith('CUT-') ? sku.slice(4) : sku
}

/** True for real Highland cabinets that should show door/drawer faces. */
export function isCabinetFaceSku(sku: string): boolean {
  const item = getSku(normalizeSku(sku))
  if (!item || item.isSynthetic || item.isFiller || item.isPanel || item.isAppliance) return false
  if (item.category.startsWith('Accessory') || item.category.startsWith('Moulding')) return false
  return /^(Wall|Base|Tall|Vanity)/.test(item.category)
}

/** Floor-standing bases, vanities, and tall cabinets keep a toe-kick band under the face. */
export function cabinetFaceExcludesToeKick(sku: string): boolean {
  const code = normalizeSku(sku)
  if (!isCabinetFaceSku(code) || code.startsWith('KD')) return false
  const item = getSku(code)
  if (!item) return false
  return item.placement === 'lower' || item.placement === 'both'
}

export function cabinetFaceHeightIn(sku: string, renderedHeightIn: number, toeKickIn: number): number {
  if (!cabinetFaceExcludesToeKick(sku)) return renderedHeightIn
  return Math.max(1, renderedHeightIn - Math.max(0, toeKickIn))
}

function clampPanel(panel: FacePanel, widthIn: number, heightIn: number): FacePanel {
  const x = Math.min(Math.max(0, panel.x), widthIn)
  const y = Math.min(Math.max(0, panel.y), heightIn)
  const w = Math.max(0.2, Math.min(panel.w, widthIn - x))
  const h = Math.max(0.2, Math.min(panel.h, heightIn - y))
  return { ...panel, x, y, w, h }
}

function door(x: number, y: number, w: number, h: number, pullSide: PullSide, cue?: FaceCue): FacePanel {
  return { kind: 'door', x, y, w, h, pull: { side: pullSide, orientation: 'vertical' }, cue }
}

function drawer(x: number, y: number, w: number, h: number, pullSide: PullSide = 'center'): FacePanel {
  return {
    kind: 'drawer',
    x,
    y,
    w,
    h,
    pull: { side: pullSide, orientation: 'horizontal' },
  }
}

function falseFront(x: number, y: number, w: number, h: number): FacePanel {
  return { kind: 'false-front', x, y, w, h }
}

function cutout(x: number, y: number, w: number, h: number): FacePanel {
  return { kind: 'cutout', x, y, w, h }
}

function openShelf(x: number, y: number, w: number, h: number): FacePanel {
  return { kind: 'open-shelf', x, y, w, h }
}

function blind(x: number, y: number, w: number, h: number): FacePanel {
  return { kind: 'blind', x, y, w, h }
}

function wineGrid(x: number, y: number, w: number, h: number): FacePanel {
  return { kind: 'wine-grid', x, y, w, h }
}

function insetBox(widthIn: number, heightIn: number): { x: number; y: number; w: number; h: number } {
  const padX = Math.min(0.55, widthIn * 0.06)
  const padY = Math.min(0.45, heightIn * 0.05)
  return { x: padX, y: padY, w: Math.max(0.4, widthIn - padX * 2), h: Math.max(0.4, heightIn - padY * 2) }
}

function splitWidths(total: number, parts: number): number[] {
  const inner = total - GAP * (parts - 1)
  const each = inner / parts
  return Array.from({ length: parts }, () => each)
}

function placeRow(x: number, widths: number[], make: (x: number, w: number, index: number) => FacePanel): FacePanel[] {
  const panels: FacePanel[] = []
  let cursor = x
  widths.forEach((w, index) => {
    panels.push(make(cursor, w, index))
    cursor += w + GAP
  })
  return panels
}

function buttDoors(x: number, y: number, w: number, h: number, cue?: FaceCue): FacePanel[] {
  const [left, right] = splitWidths(w, 2)
  return [
    door(x, y, left, h, 'right', cue),
    door(x + left + GAP, y, right, h, 'left', cue),
  ]
}

function singleDoor(x: number, y: number, w: number, h: number, pullSide: PullSide = 'right', cue?: FaceCue): FacePanel {
  return door(x, y, w, h, pullSide, cue)
}

function stackedDrawers(x: number, y: number, w: number, heights: number[]): FacePanel[] {
  const panels: FacePanel[] = []
  let cursor = y
  heights.forEach((rowH) => {
    panels.push(drawer(x, cursor, w, rowH))
    cursor += rowH + GAP
  })
  return panels
}

function drawerBandHeight(faceH: number): number {
  return Math.max(4.2, Math.min(6.4, faceH * 0.2))
}

function threeDrawerHeights(faceH: number): number[] {
  const usable = faceH - GAP * 2
  return [usable * 0.2, usable * 0.4, usable * 0.4]
}

function twoDrawerHeights(faceH: number): number[] {
  const usable = faceH - GAP
  return [usable * 0.5, usable * 0.5]
}

function baseDoorAndDrawer(widthIn: number, heightIn: number, doorCount: 1 | 2, drawerCount: 1 | 2): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  const band = drawerBandHeight(box.h)
  const doorH = box.h - band - GAP
  const drawers = drawerCount === 1
    ? [drawer(box.x, box.y, box.w, band)]
    : placeRow(box.x, splitWidths(box.w, 2), (x, w) => drawer(x, box.y, w, band))
  const doors = doorCount === 1
    ? [singleDoor(box.x, box.y + band + GAP, box.w, doorH)]
    : buttDoors(box.x, box.y + band + GAP, box.w, doorH)
  return [...drawers, ...doors]
}

function sinkFalseAndDoors(widthIn: number, heightIn: number, falseCount: 1 | 2): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  const band = drawerBandHeight(box.h)
  const doorH = box.h - band - GAP
  const fronts = falseCount === 1
    ? [falseFront(box.x, box.y, box.w, band)]
    : placeRow(box.x, splitWidths(box.w, 2), (x, w) => falseFront(x, box.y, w, band))
  return [...fronts, ...buttDoors(box.x, box.y + band + GAP, box.w, doorH)]
}

function threeDrawerBank(x: number, y: number, w: number, h: number): FacePanel[] {
  return stackedDrawers(x, y, w, threeDrawerHeights(h))
}

function twoDrawerBank(x: number, y: number, w: number, h: number): FacePanel[] {
  return stackedDrawers(x, y, w, twoDrawerHeights(h))
}

function sinkColumn(x: number, y: number, w: number, h: number, doorCount: 1 | 2): FacePanel[] {
  const band = drawerBandHeight(h)
  const doorH = h - band - GAP
  const doors = doorCount === 1
    ? [singleDoor(x, y + band + GAP, w, doorH, 'right')]
    : buttDoors(x, y + band + GAP, w, doorH)
  return [falseFront(x, y, w, band), ...doors]
}

function voidSide(sku: string): 'left' | 'right' {
  if (sku.endsWith('R')) return 'right'
  return 'left'
}

function wallWidthFromSku(sku: string, fallback: number): number {
  const item = getSku(sku)
  return item?.widthIn ?? fallback
}

function wallFaces(sku: string, widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  if (sku.startsWith('WES')) return [openShelf(box.x, box.y, box.w, box.h)]
  if (sku.startsWith('WRC')) return [wineGrid(box.x, box.y, box.w, box.h)]
  if (sku.startsWith('WDC')) return [singleDoor(box.x, box.y, box.w, box.h, 'right', 'diagonal')]
  if (sku.startsWith('WLS')) return buttDoors(box.x, box.y, box.w, box.h, 'bifold')
  if (sku.startsWith('WEC')) return [singleDoor(box.x, box.y, box.w, box.h, 'right', 'angled')]
  if (sku.startsWith('WMC')) {
    const doorH = box.h * 0.58
    const shelfH = box.h - doorH - GAP
    return [...buttDoors(box.x, box.y, box.w, doorH), cutout(box.x, box.y + doorH + GAP, box.w, shelfH)]
  }
  if (sku.startsWith('WBC')) {
    const doorW = Math.min(15, box.w * 0.5)
    const blindW = box.w - doorW - GAP
    if (voidSide(sku) === 'right') {
      return [singleDoor(box.x, box.y, doorW, box.h, 'right'), blind(box.x + doorW + GAP, box.y, blindW, box.h)]
    }
    return [blind(box.x, box.y, blindW, box.h), singleDoor(box.x + blindW + GAP, box.y, doorW, box.h, 'left')]
  }
  const catalogW = wallWidthFromSku(sku, widthIn)
  if (catalogW >= 24 || widthIn >= 24) return buttDoors(box.x, box.y, box.w, box.h)
  return [singleDoor(box.x, box.y, box.w, box.h, 'right')]
}

function vanityOffset(sku: string, widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  const drawerOnLeft = sku.endsWith('DL')
  const bankW = Math.min(12 * (widthIn / (getSku(sku)?.widthIn ?? widthIn)), box.w * 0.45)
  const restW = box.w - bankW - GAP
  const doorCount: 1 | 2 = sku.startsWith('VSD36') ? 2 : 1
  if (drawerOnLeft) {
    return [
      ...twoDrawerBank(box.x, box.y, bankW, box.h),
      ...sinkColumn(box.x + bankW + GAP, box.y, restW, box.h, doorCount),
    ]
  }
  return [
    ...sinkColumn(box.x, box.y, restW, box.h, doorCount),
    ...twoDrawerBank(box.x + restW + GAP, box.y, bankW, box.h),
  ]
}

function vanityCenterBowl(sku: string, widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  const catalogW = getSku(sku)?.widthIn ?? widthIn
  const scale = widthIn / catalogW
  if (sku === 'VSD4221') {
    const side = 12 * scale * (box.w / widthIn)
    const center = box.w - side * 2 - GAP * 2
    const band = drawerBandHeight(box.h)
    const doorH = box.h - band - GAP
    return [
      drawer(box.x, box.y, side, band),
      falseFront(box.x + side + GAP, box.y, center, band),
      drawer(box.x + side + GAP + center + GAP, box.y, side, band),
      ...buttDoors(box.x + side + GAP, box.y + band + GAP, center, doorH),
    ]
  }
  const bankCatalog = sku.startsWith('VSD60') ? 15 : 12
  const centerCatalog = sku.startsWith('VSD60') ? 30 : 24
  const bankW = bankCatalog * scale * (box.w / widthIn)
  const centerW = centerCatalog * scale * (box.w / widthIn)
  const leftX = box.x
  const centerX = leftX + bankW + GAP
  const rightX = centerX + centerW + GAP
  const rightW = box.x + box.w - rightX
  return [
    ...threeDrawerBank(leftX, box.y, bankW, box.h),
    ...sinkColumn(centerX, box.y, centerW, box.h, 2),
    ...threeDrawerBank(rightX, box.y, rightW, box.h),
  ]
}

function vanityDoubleSink(widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  const scale = box.w / widthIn
  const sideW = 24 * scale
  const centerW = box.w - sideW * 2 - GAP * 2
  return [
    ...sinkColumn(box.x, box.y, sideW, box.h, 2),
    ...threeDrawerBank(box.x + sideW + GAP, box.y, centerW, box.h),
    ...sinkColumn(box.x + sideW + GAP + centerW + GAP, box.y, sideW, box.h, 2),
  ]
}

function baseFaces(sku: string, widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  if (sku === 'B09FHD') return [singleDoor(box.x, box.y, box.w, box.h)]
  if (sku === 'B24FHD') return buttDoors(box.x, box.y, box.w, box.h)
  if (sku.startsWith('2DB')) return stackedDrawers(box.x, box.y, box.w, twoDrawerHeights(box.h))
  if (sku.startsWith('3DB') || sku.startsWith('VDB')) return stackedDrawers(box.x, box.y, box.w, threeDrawerHeights(box.h))
  if (sku === 'SB36' || sku === 'SB42') return sinkFalseAndDoors(widthIn, heightIn, 2)
  if (sku.startsWith('SB') || sku.startsWith('VSB')) return sinkFalseAndDoors(widthIn, heightIn, 1)
  if (sku === 'FSM36') {
    const apron = box.h * 0.32
    return [cutout(box.x, box.y, box.w, apron), ...buttDoors(box.x, box.y + apron + GAP, box.w, box.h - apron - GAP)]
  }
  if (sku === 'CSB42') return sinkFalseAndDoors(widthIn, heightIn, 1)
  if (sku === 'BMC30') {
    const opening = box.h * 0.58
    return [cutout(box.x, box.y, box.w, opening), drawer(box.x, box.y + opening + GAP, box.w, box.h - opening - GAP)]
  }
  if (sku.startsWith('BLS')) return buttDoors(box.x, box.y, box.w, box.h, 'bifold')
  if (sku.startsWith('BBC')) {
    const doorSideW = box.w * 0.5
    const blindW = box.w - doorSideW - GAP
    const band = drawerBandHeight(box.h)
    const doorH = box.h - band - GAP
    if (voidSide(sku) === 'right') {
      return [
        drawer(box.x, box.y, doorSideW, band),
        singleDoor(box.x, box.y + band + GAP, doorSideW, doorH, 'right'),
        blind(box.x + doorSideW + GAP, box.y, blindW, box.h),
      ]
    }
    return [
      blind(box.x, box.y, blindW, box.h),
      drawer(box.x + blindW + GAP, box.y, doorSideW, band),
      singleDoor(box.x + blindW + GAP, box.y + band + GAP, doorSideW, doorH, 'left'),
    ]
  }
  if (sku === 'SP09') return [drawer(box.x, box.y, box.w, box.h, 'top')]
  if (sku === 'BWRC6') {
    const usable = box.h - GAP * 4
    return stackedDrawers(box.x, box.y, box.w, Array.from({ length: 5 }, () => usable / 5))
  }
  if (sku === 'BEC24') return sinkFalseAndDoors(widthIn, heightIn, 2)
  if (sku.startsWith('BES')) return [openShelf(box.x, box.y, box.w, box.h)]
  if (/^B(09|12|15|18|21)$/.test(sku) || sku.startsWith('VB')) return baseDoorAndDrawer(widthIn, heightIn, 1, 1)
  if (/^B(24|27|30)$/.test(sku)) return baseDoorAndDrawer(widthIn, heightIn, 2, 1)
  if (/^B(33|36|42)$/.test(sku)) return baseDoorAndDrawer(widthIn, heightIn, 2, 2)
  return baseDoorAndDrawer(widthIn, heightIn, widthIn >= 24 ? 2 : 1, 1)
}

function tallFaces(sku: string, widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  if (sku.startsWith('OC')) {
    const upperH = box.h * 0.24
    const ovenH = box.h * 0.44
    const drawerH = box.h - upperH - ovenH - GAP * 2
    const drawerEach = (drawerH - GAP) / 2
    return [
      ...buttDoors(box.x, box.y, box.w, upperH),
      cutout(box.x, box.y + upperH + GAP, box.w, ovenH),
      drawer(box.x, box.y + upperH + ovenH + GAP * 2, box.w, drawerEach),
      drawer(box.x, box.y + upperH + ovenH + GAP * 2 + drawerEach + GAP, box.w, drawerEach),
    ]
  }
  const upperH = box.h * 0.6
  const lowerH = box.h - upperH - GAP
  const double = widthIn >= 24 || (getSku(sku)?.widthIn ?? 0) >= 24
  if (sku.startsWith('PC') || sku.startsWith('SVA')) {
    if (double) {
      return [
        ...buttDoors(box.x, box.y, box.w, upperH),
        ...buttDoors(box.x, box.y + upperH + GAP, box.w, lowerH),
      ]
    }
    return [
      singleDoor(box.x, box.y, box.w, upperH),
      singleDoor(box.x, box.y + upperH + GAP, box.w, lowerH),
    ]
  }
  return [singleDoor(box.x, box.y, box.w, box.h)]
}

function vanityFaces(sku: string, widthIn: number, heightIn: number): FacePanel[] {
  const box = insetBox(widthIn, heightIn)
  if (sku.startsWith('KD')) return [drawer(box.x, box.y, box.w, box.h)]
  if (sku.startsWith('VDB')) return stackedDrawers(box.x, box.y, box.w, threeDrawerHeights(box.h))
  if (sku.startsWith('VSB')) return sinkFalseAndDoors(widthIn, heightIn, 1)
  if (sku.startsWith('VSD3021') || sku.startsWith('VSD3621')) return vanityOffset(sku, widthIn, heightIn)
  if (sku === 'VSD4221' || sku === 'VSD4821D' || sku === 'VSD6021D') return vanityCenterBowl(sku, widthIn, heightIn)
  if (sku === 'VSD6021DD') return vanityDoubleSink(widthIn, heightIn)
  if (sku.startsWith('VB')) return baseDoorAndDrawer(widthIn, heightIn, 1, 1)
  if (sku === 'DV1245') return [singleDoor(box.x, box.y, box.w, box.h)]
  if (sku.startsWith('SVA')) return tallFaces(sku, widthIn, heightIn)
  return [singleDoor(box.x, box.y, box.w, box.h)]
}

/**
 * Map a Highland cabinet SKU and its rendered face size into door/drawer primitives.
 * `heightIn` is the face height: full box for wall cabinets and KD kneehole drawers,
 * and box height minus toe-kick for floor-standing bases, vanities, and tall cabinets.
 */
export function cabinetFaceLayout(sku: string, widthIn: number, heightIn: number): CabinetFaceLayout | null {
  const code = normalizeSku(sku)
  if (!isCabinetFaceSku(code)) return null
  if (!(widthIn > 0) || !(heightIn > 0)) return null
  const item = getSku(code)
  if (!item) return null

  let panels: FacePanel[]
  if (item.category.startsWith('Wall')) panels = wallFaces(code, widthIn, heightIn)
  else if (item.category.startsWith('Tall') || code.startsWith('SVA')) panels = tallFaces(code, widthIn, heightIn)
  else if (item.category.startsWith('Vanity')) panels = vanityFaces(code, widthIn, heightIn)
  else panels = baseFaces(code, widthIn, heightIn)

  return {
    sku: code,
    widthIn,
    heightIn,
    panels: panels.map((panel) => clampPanel(panel, widthIn, heightIn)),
  }
}

export function facePanelsInsideBounds(layout: CabinetFaceLayout): boolean {
  return layout.panels.every((panel) => (
    panel.x >= -EPS &&
    panel.y >= -EPS &&
    panel.w > 0 &&
    panel.h > 0 &&
    panel.x + panel.w <= layout.widthIn + EPS &&
    panel.y + panel.h <= layout.heightIn + EPS
  ))
}

export interface CabinetFacePalette {
  stroke: string
  inset: string
  fill: string
  cutout: string
  shelf: string
  pull: string
  halo: string
}

export function cabinetFacePalette(crewBw: boolean): CabinetFacePalette {
  if (crewBw) {
    return {
      stroke: '#000000',
      inset: '#000000',
      fill: '#ffffff',
      cutout: '#f2f2f2',
      shelf: '#000000',
      pull: '#000000',
      halo: '#ffffff',
    }
  }
  return {
    stroke: '#5c6b73',
    inset: '#7a868c',
    fill: '#f7f1e4',
    cutout: '#e7eef2',
    shelf: '#6d7c84',
    pull: '#2f3d44',
    halo: '#ffffff',
  }
}

export function cabinetFaceColorsAreMonochrome(markup: string): boolean {
  const colors = markup.match(/#(?:[0-9a-fA-F]{3,8})\b|rgba?\([^)]+\)/g) ?? []
  return colors.every((color) => {
    const hex = color.toLowerCase()
    if (hex === '#000' || hex === '#000000' || hex === '#fff' || hex === '#ffffff') return true
    if (/^#([0-9a-f])\1\1$/i.test(hex)) return true
    if (/^#([0-9a-f]{2})\1\1$/i.test(hex)) return true
    return false
  })
}

export function countFaceKinds(layout: CabinetFaceLayout): Record<FacePanelKind, number> {
  const counts: Record<FacePanelKind, number> = {
    door: 0,
    drawer: 0,
    'false-front': 0,
    cutout: 0,
    'open-shelf': 0,
    blind: 0,
    'wine-grid': 0,
  }
  for (const panel of layout.panels) counts[panel.kind] += 1
  return counts
}
