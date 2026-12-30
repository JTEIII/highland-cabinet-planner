export const FINISHES = [
  'Shaker Luxe',
  'Shaker Modern Slate',
  'Shaker White',
  'Shaker Grey',
  'Onyx Black',
  'Signature Blue',
  'Nano White',
  'Nano Green',
] as const

export const DOOR_STYLES = [
  { code: 'S-LUX', finish: 'Shaker Luxe' },
  { code: 'S-MSL', finish: 'Shaker Modern Slate' },
  { code: 'S-WHS', finish: 'Shaker White' },
  { code: 'S-GRY', finish: 'Shaker Grey' },
  { code: 'S-ONX', finish: 'Onyx Black' },
  { code: 'S-BLU', finish: 'Signature Blue' },
  { code: 'N-WHT', finish: 'Nano White' },
  { code: 'N-GRN', finish: 'Nano Green' },
] as const

export type Finish = (typeof FINISHES)[number]

const PICKER_TABS = [
  'Base',
  'Drawer Base',
  'Sink Base',
  'Corner',
  'Wall',
  'Fridge Wall',
  'Tall',
  'Vanity',
  'Bath Fixtures',
  'Fillers & Panels',
  'Appliances',
] as const

export type PickerTab = (typeof PICKER_TABS)[number]

export type RunKind = 'lower' | 'upper'

export type Placement = 'lower' | 'upper' | 'both' | 'none'

export type UpperHeight = 30 | 36 | 42

export type RoomPresetId =
  | 'single-wall'
  | 'l-shape'
  | 'u-shape'
  | 'galley'
  | 'kitchen-island'
  | 'bath-vanity'
  | 'laundry'
  | 'hallway'
  | 'bar-area'
  | 'custom'

export type WallRole =
  | 'north'
  | 'west'
  | 'east'
  | 'south'
  | 'free'

export interface CatalogItem {
  code: string
  category: string
  widthIn: number | null
  heightIn: number | null
  depthIn: number | null
  description: string
  catalogPage: number
  pdfPage: number
  notes: string
  pickerTab: PickerTab
  placement: Placement
  isCorner: boolean
  isFiller: boolean
  isPanel: boolean
  isAppliance: boolean
  isSynthetic: boolean
  /** True when elevation drawings should show door and drawer faces. */
  hasDoorFace: boolean
  cornerAlongAdjacentIn: number | null
}

export interface PlacedItem {
  id: string
  sku: string
  run: RunKind
  offsetIn: number
  widthIn: number
  heightIn: number
  depthIn: number
  cutWidthIn?: number
  stockSku?: string
  hand?: 'L' | 'R'
  label?: string
  /** Exposed end panel on the cabinet start edge (smaller offset). Omitted means none. */
  endPanelLeft?: boolean
  /** Exposed end panel on the cabinet end edge (offset + width). Omitted means none. */
  endPanelRight?: boolean
}

export type DoorSwing = 'none' | 'in' | 'out'
export type DoorHinge = 'start' | 'end'

export interface Opening {
  id: string
  kind: 'window' | 'door'
  offsetIn: number
  widthIn: number
  heightIn: number
  sillIn: number
  /** Door swing. Omitted or `'none'` keeps cased openings and older layouts unchanged. */
  swing?: DoorSwing
  /** Hinge side along the wall offset direction. Omitted means `'start'`. */
  hinge?: DoorHinge
}

export interface PlanVertex {
  x: number
  y: number
}

export interface Wall {
  id: string
  name: string
  lengthIn: number
  role: WallRole
  originX: number
  originY: number
  dirX: number
  dirY: number
  inwardX: number
  inwardY: number
  items: PlacedItem[]
  openings: Opening[]
}

export type IslandRotation = 0 | 90 | 180 | 270

export interface Island {
  enabled: boolean
  name: string
  xIn: number
  yIn: number
  widthIn: number
  depthIn: number
  items: PlacedItem[]
  /** Plan orientation. Omitted means 0° so older layouts stay valid. */
  rotationDeg?: IslandRotation
  /** Finished island back panel on the edge opposite the cabinet fronts. Omitted means none. */
  backPanel?: boolean
}

export interface RoomSettings {
  ceilingHeightIn: number
  counterHeightIn: number
  baseHeightIn: number
  topThicknessIn: number
  backsplashGapIn: number
  upperHeightIn: UpperHeight
  toeKickIn: number
}

export interface TrimItem {
  id: string
  sku: string
  qty: number
  finish: Finish
  note?: string
}

export interface Layout {
  version: 1
  id: string
  name: string
  finish: Finish
  /** Upper-cabinet finish. Omitted or equal to finish means uppers match lowers. */
  upperFinish?: Finish
  preset: RoomPresetId
  room: RoomSettings
  walls: Wall[]
  island: Island | null
  trim?: TrimItem[]
  /** Ordered closed-loop corners for a custom polygon room, in plan inches. */
  polygon?: PlanVertex[]
}

export interface HouseProject {
  version: 2
  id: string
  name: string
  defaultFinish: Finish
  rooms: Layout[]
  activeRoomId: string
}

export interface SavedLayoutIndex {
  id: string
  name: string
  updatedAt: string
}

type WarningSeverity = 'error' | 'warn' | 'info'

export interface LayoutWarning {
  id: string
  severity: WarningSeverity
  wallId?: string
  itemId?: string
  message: string
}

export interface RunMath {
  wallLengthIn: number
  usedIn: number
  remainingIn: number
  over: boolean
}

export interface Walkway {
  id: string
  label: string
  clearanceIn: number
  x1: number
  y1: number
  x2: number
  y2: number
  status: 'ok' | 'standard-tight' | 'tight'
}

export interface BomRow {
  sku: string
  qty: number
  category: string
  description: string
  widthIn: number | null
  heightIn: number | null
  depthIn: number | null
  notes: string[]
}

export interface ProjectBomRow extends BomRow {
  finish: Finish
  rooms: string[]
  roomBreakdown: string
  portalSku: string
  catalogSku: string
}

export interface Selection {
  wallId: string | 'island'
  itemId: string
}
