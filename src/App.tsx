import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ElevationView } from './components/ElevationView'
import { InchField } from './components/InchField'
import { PlanView } from './components/PlanView'
import { Step4Order } from './components/Step4Order'
import { applianceBom, bathFixtureBom, buildBom, buildProjectBom } from './lib/bom'
import { finishCode, upperFinishOf } from './lib/finishes'
import { skuDimsLabel } from './lib/catalog'
import { collectWarnings } from './lib/collisions'
import { applyDefaultWallFillers, FRIDGE_BAY_SPACE_MESSAGE, fridgeBayCanPlace, placeFridgeBay } from './lib/defaultFillers'
import { fillerCapNotice, STANDARD_FILLER_SKUS } from './lib/fillers'
import {
  hoodOffsetOverRange,
  islandAsWall,
  islandOrientationLabel,
  largestGap,
  offsetAlongWall,
  planGhostRunsForItem,
  planGhostRunsForSku,
  runMath,
  snapAlongRun,
  type PlanGhost,
} from './lib/geometry'
import { POLYGON_STARTERS, polygonValidationError, snapPolygonVertices } from './lib/polygon'
import { elevationOffsetFromSvgX } from './lib/elevationLayout'
import { planPrintOrientation, printElevationWalls } from './lib/printLayout'
import { formatInches, parseInches } from './lib/inches'
import { formatRunReadout } from './lib/readout'
import {
  addOpening,
  deleteItem,
  fillIslandGap,
  fillRemainingGap,
  moveItem,
  placeCustomFiller,
  placeIslandFiller,
  placeSku,
  placeSkuOnIsland,
  placeStandardFiller,
  removeOpening,
  setCustomFillerWidth,
  setIslandBackPanel,
  setItemEndPanel,
  setItemOffset,
  switchUpperHeight,
  updateOpening,
} from './lib/layout'
import {
  activeRoom,
  addRoomToProject,
  ADD_ROOM_KINDS,
  createProject,
  defaultRoomName,
  MAX_PROJECT_ROOMS,
  migrateLayoutToProject,
  removeRoomFromProject,
  renameProject,
  renameRoomInProject,
  replaceActiveRoomLayout,
  roomHasUpperItems,
  setActiveRoom,
  setRoomFinish,
  setRoomUpperFinish,
  uniqueRoomName,
  updateActiveRoom,
  type AddRoomKind,
} from './lib/project'
import {
  addPolygonCorner,
  createLayoutFromPreset,
  removePolygonCorner,
  renameWall,
  rotateIsland,
  setIslandPosition,
  setIslandSize,
  setLayoutPolygon,
  setWallLength,
  updatePolygonCorner,
} from './lib/rooms'
import { createSampleLShape } from './lib/sample'
import { buildProjectShareUrl, decodeProjectFromUrlOrToken, shareLinkExceedsCap } from './lib/shareLink'
import {
  autosaveProject,
  clearPreLinkBackup,
  downloadText,
  exportProjectJson,
  importProjectJson,
  layoutHasWork,
  listSavedLayouts,
  loadActiveProject,
  loadPreLinkBackupProject,
  loadProject,
  projectHasWork,
  rememberPreLinkBackupProject,
  saveProject,
} from './lib/storage'
import { filterTrayItems, type TrayTab } from './lib/tray'
import {
  DOOR_STYLES,
  type Finish,
  type HouseProject,
  type Layout,
  type Opening,
  type RunKind,
  type Selection,
  type UpperHeight,
} from './lib/types'

type Step = 1 | 2 | 3 | 4
type RoomKind = 'kitchen' | 'bath'
type ShapeId = 'single-wall' | 'l-shape' | 'u-shape' | 'galley' | 'island'
type PendingReset =
  | { kind: 'shape'; shape: ShapeId; roomKind: RoomKind }
  | { kind: 'fresh' }
  | { kind: 'sample'; step: Step }
  | { kind: 'delete-room' }

type DragState =
  | { kind: 'item'; wallId: string; itemId: string; widthIn: number }
  | { kind: 'opening'; wallId: string; openingId: string; widthIn: number }
  | { kind: 'tray'; sku: string; widthIn: number; run: RunKind }

const STEPS = [
  { id: 1 as Step, label: 'Room & Walls' },
  { id: 2 as Step, label: 'Openings & Appliances' },
  { id: 3 as Step, label: 'Cabinets & Fillers' },
  { id: 4 as Step, label: 'Crew Sheet' },
]

const SHAPES: { id: ShapeId; label: string }[] = [
  { id: 'single-wall', label: 'Single Wall' },
  { id: 'l-shape', label: 'L-Shape' },
  { id: 'u-shape', label: 'U-Shape' },
  { id: 'galley', label: 'Galley' },
  { id: 'island', label: 'Island' },
]

const STEP2_TOOLS = [
  { id: 'window', label: 'Window' },
  { id: 'door', label: 'Doorway' },
  { id: 'SINK36', label: 'Sink' },
  { id: 'RANGE30', label: 'Range' },
  { id: 'DW24', label: 'Dishwasher' },
  { id: 'FRIDGE36', label: 'Refrigerator' },
  { id: 'OTR30', label: 'OTR Microwave' },
  { id: 'HOOD30', label: 'Hood 30"' },
  { id: 'HOOD36', label: 'Hood 36"' },
] as const

const BATH_STEP2_TOOLS = [
  { id: 'TOILET', label: 'Toilet' },
  { id: 'TUB60', label: 'Tub 60"' },
  { id: 'TUB30', label: 'Alcove Tub' },
  { id: 'SHOWER36', label: 'Shower 36"' },
  { id: 'SHOWER60', label: 'Shower 60"' },
] as const

function freshProject(): HouseProject {
  return createProject('New House Project')
}

function roomKindOf(layout: Layout): RoomKind {
  return layout.preset === 'bath-vanity' ? 'bath' : 'kitchen'
}

function trayFor(layout: Layout): TrayTab {
  return layout.preset === 'bath-vanity' ? 'Vanity' : 'Base'
}

function doorSwingChoice(opening: Opening): string {
  if (opening.kind !== 'door' || (opening.swing !== 'in' && opening.swing !== 'out')) return 'none'
  return `${opening.swing}-${opening.hinge === 'end' ? 'end' : 'start'}`
}

function doorSwingPatch(choice: string): Pick<Opening, 'swing' | 'hinge'> {
  if (choice === 'in-start') return { swing: 'in', hinge: 'start' }
  if (choice === 'in-end') return { swing: 'in', hinge: 'end' }
  if (choice === 'out-start') return { swing: 'out', hinge: 'start' }
  if (choice === 'out-end') return { swing: 'out', hinge: 'end' }
  return { swing: 'none', hinge: 'start' }
}

function shapeOf(layout: Layout): ShapeId {
  if (layout.island?.enabled) return 'island'
  if (layout.preset === 'l-shape' || layout.preset === 'u-shape' || layout.preset === 'galley' || layout.preset === 'single-wall') {
    return layout.preset
  }
  return 'single-wall'
}

interface LinkBoot {
  project: HouseProject
  step: Step
  roomKind: RoomKind
  wallId: string
  trayTab: TrayTab
  linkBanner: string | null
  linkError: string | null
  previousProject: HouseProject | null
}

function bootFromStorage(project: HouseProject, extras: Partial<LinkBoot> = {}): LinkBoot {
  const layout = activeRoom(project)
  return {
    project,
    step: 1,
    roomKind: roomKindOf(layout),
    wallId: layout.walls[0]?.id ?? '',
    trayTab: trayFor(layout),
    linkBanner: null,
    linkError: null,
    previousProject: null,
    ...extras,
  }
}

function clearLayoutHash(): void {
  if (typeof window === 'undefined') return
  if (!window.location.hash.includes('layout=')) return
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

function bootFromHash(): LinkBoot {
  const local = loadActiveProject() ?? freshProject()
  const backup = loadPreLinkBackupProject()
  if (typeof window === 'undefined' || !window.location.hash.includes('layout=')) {
    if (backup) {
      return bootFromStorage(local, {
        step: 3,
        linkBanner: local.name,
        previousProject: backup,
      })
    }
    return bootFromStorage(local)
  }
  const decoded = decodeProjectFromUrlOrToken(window.location.href)
  if (!decoded.ok) return bootFromStorage(local, { linkError: decoded.error.message, previousProject: backup })
  const previous = rememberPreLinkBackupProject(local) ?? backup
  autosaveProject(decoded.project)
  return bootFromStorage(decoded.project, {
    step: 3,
    linkBanner: decoded.project.name,
    previousProject: previous,
  })
}

function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } | null {
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const pt = svg.createSVGPoint()
  pt.x = clientX
  pt.y = clientY
  const mapped = pt.matrixTransform(ctm.inverse())
  return { x: mapped.x, y: mapped.y }
}

function hitSvg(svg: SVGSVGElement | null, clientX: number, clientY: number): boolean {
  if (!svg) return false
  const rect = svg.getBoundingClientRect()
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
}

export default function App() {
  const [boot] = useState(bootFromHash)
  const [project, setProject] = useState<HouseProject>(boot.project)
  const layout = activeRoom(project)
  const setLayout = (value: Layout | ((prev: Layout) => Layout)) => {
    setProject((prev) => updateActiveRoom(prev, typeof value === 'function' ? value(activeRoom(prev)) : value))
  }
  const [step, setStep] = useState<Step>(boot.step)
  const [roomKind, setRoomKind] = useState<RoomKind>(boot.roomKind)
  const [wallId, setWallId] = useState(boot.wallId)
  const [selected, setSelected] = useState<Selection | null>(null)
  const [query, setQuery] = useState('')
  const [trayTab, setTrayTab] = useState<TrayTab>(boot.trayTab)
  const [widthFilter, setWidthFilter] = useState('')
  const [allWallHeights, setAllWallHeights] = useState(false)
  const [pendingReset, setPendingReset] = useState<PendingReset | null>(null)
  const [undoProject, setUndoProject] = useState<HouseProject | null>(null)
  const [customFill, setCustomFill] = useState('1.5')
  const [saved, setSaved] = useState(listSavedLayouts())
  const [importError, setImportError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [linkBanner, setLinkBanner] = useState<string | null>(boot.linkBanner)
  const [linkError, setLinkError] = useState<string | null>(boot.linkError)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [previousProject, setPreviousProject] = useState<HouseProject | null>(boot.previousProject)
  const [addRoomOpen, setAddRoomOpen] = useState(false)
  const [addRoomKind, setAddRoomKind] = useState<AddRoomKind>('laundry')
  const [addRoomName, setAddRoomName] = useState('Laundry Room')
  const [addRoomFinish, setAddRoomFinish] = useState<Finish>(boot.project.defaultFinish)
  const [orderScope, setOrderScope] = useState<'house' | 'room'>('house')
  const [copiedLink, setCopiedLink] = useState(false)
  const [viewEpoch, setViewEpoch] = useState(0)
  const [polygonNotice, setPolygonNotice] = useState<{ roomId: string; message: string } | null>(null)
  const [shareFallback, setShareFallback] = useState<string | null>(null)
  const [badge, setBadge] = useState<string | null>(null)
  const [fridgeNotice, setFridgeNotice] = useState<string | null>(null)
  const [crewBw, setCrewBw] = useState(false)
  const [skipEmptyElevations, setSkipEmptyElevations] = useState(true)
  const [includePartsList, setIncludePartsList] = useState(true)
  const [ghost, setGhost] = useState<PlanGhost | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const planLowerSvgRef = useRef<SVGSVGElement>(null)
  const planUpperSvgRef = useRef<SVGSVGElement>(null)
  const elevRef = useRef<SVGSVGElement>(null)
  const projectRef = useRef(project)
  const layoutRef = useRef(layout)
  const wallIdRef = useRef(wallId)
  const dragRef = useRef<DragState | null>(null)
  const dragMovedRef = useRef(false)
  const dragStartRef = useRef({ x: 0, y: 0 })
  const skipClickRef = useRef(false)
  const trayHoldTimerRef = useRef<number | null>(null)
  const trayArmedRef = useRef(false)
  const dragSnapshotRef = useRef<{ kind: 'item' | 'opening'; wallId: string; id: string; offsetIn: number } | null>(null)

  useEffect(() => {
    projectRef.current = project
    layoutRef.current = layout
    wallIdRef.current = wallId
  }, [project, layout, wallId])

  const islandSelected = wallId === 'island' && Boolean(layout.island?.enabled)
  const wall = islandSelected ? undefined : layout.walls.find((w) => w.id === wallId) ?? layout.walls[0]
  const islandWall = islandSelected && layout.island ? islandAsWall(layout.island) : null
  const hostId = islandSelected ? 'island' : wall?.id ?? ''
  const activeWall = islandWall ?? wall
  const warnings = useMemo(() => collectWarnings(layout), [layout])
  const blocking = warnings.filter((w) => w.severity !== 'info')
  const bom = useMemo(() => buildBom(layout), [layout])
  const projectBom = useMemo(() => buildProjectBom(project), [project])
  const applianceRows = useMemo(() => applianceBom(bom), [bom])
  const fixtureRows = useMemo(() => bathFixtureBom(bom), [bom])
  const lowerMath = activeWall ? runMath(layout, activeWall, 'lower') : null
  const upperMath = wall ? runMath(layout, wall, 'upper') : null
  const lowerGap = activeWall ? largestGap(layout, activeWall, 'lower') : null
  const upperGap = wall ? largestGap(layout, wall, 'upper') : null
  const capNotice = fillerCapNotice(Math.max(lowerGap?.widthIn ?? 0, upperGap?.widthIn ?? 0))
  const selectedItem = (islandSelected ? layout.island?.items : wall?.items)?.find((i) => i.id === selected?.itemId) ?? null
  const selectedOpening = wall?.openings.find((o) => o.id === selected?.itemId) ?? null

  const trayItems = useMemo(
    () => filterTrayItems(query, trayTab, widthFilter, layout.room.upperHeightIn, allWallHeights),
    [query, trayTab, widthFilter, layout.room.upperHeightIn, allWallHeights],
  )

  useEffect(() => {
    autosaveProject(project)
  }, [project])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])

  useEffect(() => {
    document.querySelector('.room-tabs button.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
  }, [layout.id])

  const patch = (next: Layout) => {
    setUndoProject(null)
    setPreviousProject(null)
    clearPreLinkBackup()
    setLayout(next)
  }

  const showRoom = (next: Layout) => {
    setWallId(next.walls[0]?.id ?? '')
    setSelected(null)
    setRoomKind(roomKindOf(next))
    setTrayTab(trayFor(next))
    setViewEpoch((epoch) => epoch + 1)
  }

  const loadProjectIntoUi = (next: HouseProject, nextStep: Step = step, rememberUndo = false) => {
    const room = activeRoom(next)
    setViewEpoch((epoch) => epoch + 1)
    setUndoProject(rememberUndo ? project : null)
    setProject(next)
    showRoom(room)
    setStep(nextStep)
    setMenuOpen(false)
    setPendingReset(null)
    setLinkBanner(null)
    setPreviousProject(null)
    setLinkError(null)
    setAddRoomOpen(false)
    clearPreLinkBackup()
  }

  const loadLayoutIntoUi = (next: Layout, nextStep: Step = step, rememberUndo = false) => {
    loadProjectIntoUi(migrateLayoutToProject(next), nextStep, rememberUndo)
  }

  const replaceActiveRoomInUi = (next: Layout, nextStep: Step = step, rememberUndo = false) => {
    loadProjectIntoUi(replaceActiveRoomLayout(project, next), nextStep, rememberUndo)
  }

  const dismissLinkBanner = () => {
    setLinkBanner(null)
    setPreviousProject(null)
    setLinkError(null)
    clearPreLinkBackup()
  }

  const restorePreviousLayout = () => {
    if (!previousProject) return
    loadProjectIntoUi(previousProject, 3)
  }

  const copyShareLink = async () => {
    let url = ''
    setCopyError(null)
    try {
      url = buildProjectShareUrl(project, `${window.location.origin}${window.location.pathname}`)
    } catch {
      setCopyError('Could not copy share link: Could not build a share link for this layout.')
      return
    }
    if (shareLinkExceedsCap(url)) {
      setCopyError('Could not copy share link: layout is too large for a share link.')
      return
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(url)
      setShareFallback(null)
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 1600)
    } catch {
      setShareFallback(url)
    }
  }

  useEffect(() => {
    if (boot.linkBanner) clearLayoutHash()
  }, [boot.linkBanner])

  useEffect(() => {
    const onHashChange = () => {
      if (!window.location.hash.includes('layout=')) return
      const decoded = decodeProjectFromUrlOrToken(window.location.href)
      if (!decoded.ok) {
        setLinkError(decoded.error.message)
        return
      }
      const previous = rememberPreLinkBackupProject(projectRef.current)
      autosaveProject(decoded.project)
      const room = activeRoom(decoded.project)
      setViewEpoch((epoch) => epoch + 1)
      setUndoProject(null)
      setProject(decoded.project)
      setWallId(room.walls[0]?.id ?? '')
      setSelected(null)
      setRoomKind(roomKindOf(room))
      setTrayTab(trayFor(room))
      setStep(3)
      setMenuOpen(false)
      setPendingReset(null)
      setLinkError(null)
      setLinkBanner(decoded.project.name)
      setPreviousProject(previous)
      clearLayoutHash()
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const buildShapeLayout = (shape: ShapeId, kind: RoomKind, current: Layout): Layout | null => {
    if (kind === 'bath') {
      if (current.preset === 'bath-vanity') return null
      const next = createLayoutFromPreset('bath-vanity', current.name || 'Bath vanity')
      return { ...next, finish: current.finish, name: current.name || 'Bath vanity' }
    }
    if (kind === 'kitchen' && current.preset !== 'bath-vanity' && shapeOf(current) === shape) return null
    const preset = shape === 'island' ? 'kitchen-island' : shape
    const next = createLayoutFromPreset(preset, current.name || 'New kitchen')
    return {
      ...next,
      finish: current.finish,
      name: current.name || next.name,
      room: {
        ...next.room,
        upperHeightIn: current.room.upperHeightIn,
        ceilingHeightIn: current.room.ceilingHeightIn,
        backsplashGapIn: current.room.backsplashGapIn,
      },
    }
  }

  const applyShape = (shape: ShapeId, kind: RoomKind = roomKind) => {
    const next = buildShapeLayout(shape, kind, layout)
    if (!next) return
    if (layoutHasWork(layout)) {
      setPendingReset({ kind: 'shape', shape, roomKind: kind })
      return
    }
    replaceActiveRoomInUi(next, 1, false)
  }

  const requestFresh = () => {
    setMenuOpen(false)
    if (projectHasWork(project)) {
      setPendingReset({ kind: 'fresh' })
      return
    }
    loadProjectIntoUi(freshProject(), 1, false)
  }

  const requestSample = (nextStep: Step) => {
    setMenuOpen(false)
    if (projectHasWork(project)) {
      setPendingReset({ kind: 'sample', step: nextStep })
      return
    }
    loadLayoutIntoUi(createSampleLShape(), nextStep, false)
  }

  const confirmPendingReset = () => {
    if (!pendingReset) return
    if (pendingReset.kind === 'shape') {
      const next = buildShapeLayout(pendingReset.shape, pendingReset.roomKind, layout)
      if (next) replaceActiveRoomInUi(next, 1, projectHasWork(project))
      return
    }
    if (pendingReset.kind === 'fresh') {
      loadProjectIntoUi(freshProject(), 1, projectHasWork(project))
      return
    }
    if (pendingReset.kind === 'delete-room') {
      const next = removeRoomFromProject(project, layout.id)
      setPendingReset(null)
      setProject(next)
      showRoom(activeRoom(next))
      return
    }
    loadLayoutIntoUi(createSampleLShape(), pendingReset.step, projectHasWork(project))
  }

  const undoRoomChange = () => {
    if (!undoProject) return
    setProject(undoProject)
    showRoom(activeRoom(undoProject))
    setUndoProject(null)
    setStep(1)
  }

  const switchRoom = (roomId: string) => {
    const next = setActiveRoom(project, roomId)
    setProject(next)
    showRoom(activeRoom(next))
    setAddRoomOpen(false)
  }

  const atRoomCap = project.rooms.length >= MAX_PROJECT_ROOMS

  const openAddRoom = () => {
    if (atRoomCap) return
    const kind: AddRoomKind = 'laundry'
    setAddRoomKind(kind)
    setAddRoomName(uniqueRoomName(project, defaultRoomName(kind)))
    setAddRoomFinish(project.defaultFinish)
    setAddRoomOpen(true)
  }

  const confirmAddRoom = () => {
    const next = addRoomToProject(project, addRoomKind, addRoomName, addRoomFinish)
    setProject(next)
    showRoom(activeRoom(next))
    setAddRoomOpen(false)
    setStep(1)
  }

  const requestDeleteRoom = () => {
    if (project.rooms.length <= 1) return
    if (layoutHasWork(layout)) {
      setPendingReset({ kind: 'delete-room' })
      return
    }
    const next = removeRoomFromProject(project, layout.id)
    setProject(next)
    showRoom(activeRoom(next))
  }

  const hostWall = (current: Layout, id: string) => {
    if (id === 'island' && current.island?.enabled) return islandAsWall(current.island)
    return current.walls.find((w) => w.id === id) ?? current.walls[0]
  }

  const offsetFromPointer = (clientX: number, clientY: number, widthIn: number): number | null => {
    const current = layoutRef.current
    const host = hostWall(current, wallIdRef.current)
    if (!host) return null
    const anchors = [
      ...host.items.flatMap((item) => [item.offsetIn, item.offsetIn + item.widthIn]),
      ...host.openings.flatMap((op) => [op.offsetIn, op.offsetIn + op.widthIn]),
    ]
    if (hitSvg(elevRef.current, clientX, clientY) && elevRef.current) {
      const pt = svgPoint(elevRef.current, clientX, clientY)
      if (!pt) return null
      return snapAlongRun(elevationOffsetFromSvgX(pt.x, widthIn, host), widthIn, host.lengthIn, anchors)
    }
    for (const svg of [planLowerSvgRef.current, planUpperSvgRef.current]) {
      if (hitSvg(svg, clientX, clientY) && svg) {
        const pt = svgPoint(svg, clientX, clientY)
        if (!pt) return null
        const along = offsetAlongWall(host, pt.x, pt.y)
        return snapAlongRun(along - widthIn / 2, widthIn, host.lengthIn, anchors)
      }
    }
    return null
  }

  const ghostRunsForDrag = (drag: DragState): { lower: boolean; upper: boolean } => {
    if (drag.kind === 'opening') return { lower: true, upper: true }
    if (drag.kind === 'tray') return planGhostRunsForSku(drag.sku, drag.run)
    const current = layoutRef.current
    const item = (drag.wallId === 'island' ? current.island?.items : current.walls.find((w) => w.id === drag.wallId)?.items)?.find((row) => row.id === drag.itemId)
    return item ? planGhostRunsForItem(item) : { lower: true, upper: false }
  }

    const applyDragOffset = (drag: DragState, offset: number) => {
    setUndoProject(null)
    setLayout((prev) => {
      if (drag.kind === 'item') return setItemOffset(prev, drag.wallId, drag.itemId, offset)
      if (drag.kind === 'opening') return updateOpening(prev, drag.wallId, drag.openingId, { offsetIn: offset })
      return prev
    })
  }

  useEffect(() => {
    const clearTrayHold = () => {
      if (trayHoldTimerRef.current != null) {
        window.clearTimeout(trayHoldTimerRef.current)
        trayHoldTimerRef.current = null
      }
    }
    const move = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const dx = event.clientX - dragStartRef.current.x
      const dy = event.clientY - dragStartRef.current.y
      if (drag.kind === 'tray' && !trayArmedRef.current) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          dragRef.current = null
          clearTrayHold()
          return
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) trayArmedRef.current = true
        else return
      }
      if (Math.hypot(dx, dy) > 8) dragMovedRef.current = true
      if (!dragMovedRef.current && drag.kind === 'tray') return
      const offset = offsetFromPointer(event.clientX, event.clientY, drag.widthIn)
      const host = hostWall(layoutRef.current, wallIdRef.current)
      if (offset == null || !host) return
      setGhost({ wallId: host.id, offsetIn: offset, widthIn: drag.widthIn, ...ghostRunsForDrag(drag) })
      setBadge(`${formatInches(offset)} from corner`)
      if (drag.kind !== 'tray') applyDragOffset(drag, offset)
    }
    const up = (event: PointerEvent) => {
      const drag = dragRef.current
      dragRef.current = null
      dragSnapshotRef.current = null
      trayArmedRef.current = false
      clearTrayHold()
      setGhost(null)
      setBadge(null)
      if (!drag) return
      const offset = offsetFromPointer(event.clientX, event.clientY, drag.widthIn)
      if (drag.kind === 'tray') {
        if (dragMovedRef.current && offset != null) {
          skipClickRef.current = true
          setUndoProject(null)
          setLayout((prev) => {
            if (wallIdRef.current === 'island') return placeSkuOnIsland(prev, drag.sku, offset)
            const id = hostWall(prev, wallIdRef.current)?.id
            if (!id) return prev
            if (drag.sku === 'FRIDGE36') {
              if (!fridgeBayCanPlace(prev, id, offset)) {
                setFridgeNotice(FRIDGE_BAY_SPACE_MESSAGE)
                return prev
              }
              setFridgeNotice(null)
              return placeFridgeBay(prev, id, offset)
            }
            return applyDefaultWallFillers(placeSku(prev, id, drag.sku, drag.run, offset), id)
          })
        }
        return
      }
      if (offset != null) applyDragOffset(drag, offset)
      if (drag.kind === 'item' && drag.wallId !== 'island') {
        setLayout((prev) => applyDefaultWallFillers(prev, drag.wallId))
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [])

  const cancelDrag = () => {
    const snap = dragSnapshotRef.current
    dragRef.current = null
    dragMovedRef.current = false
    dragSnapshotRef.current = null
    trayArmedRef.current = false
    if (trayHoldTimerRef.current != null) {
      window.clearTimeout(trayHoldTimerRef.current)
      trayHoldTimerRef.current = null
    }
    setGhost(null)
    setBadge(null)
    if (!snap) return
    setLayout((prev) => {
      if (snap.kind === 'item') return setItemOffset(prev, snap.wallId, snap.id, snap.offsetIn)
      return updateOpening(prev, snap.wallId, snap.id, { offsetIn: snap.offsetIn })
    })
  }

  const beginDrag = (drag: DragState, event: ReactPointerEvent, prevent = true) => {
    if (prevent) event.preventDefault()
    dragRef.current = drag
    dragMovedRef.current = false
    dragStartRef.current = { x: event.clientX, y: event.clientY }
    if (drag.kind === 'item') {
      const current = layoutRef.current
      const item = (drag.wallId === 'island' ? current.island?.items : current.walls.find((w) => w.id === drag.wallId)?.items)?.find((i) => i.id === drag.itemId)
      dragSnapshotRef.current = item ? { kind: 'item', wallId: drag.wallId, id: drag.itemId, offsetIn: item.offsetIn } : null
    } else if (drag.kind === 'opening') {
      const opening = layoutRef.current.walls.find((w) => w.id === drag.wallId)?.openings.find((o) => o.id === drag.openingId)
      dragSnapshotRef.current = opening ? { kind: 'opening', wallId: drag.wallId, id: drag.openingId, offsetIn: opening.offsetIn } : null
    } else {
      dragSnapshotRef.current = null
    }
    if (drag.kind !== 'tray') {
      trayArmedRef.current = true
      return
    }
    trayArmedRef.current = event.pointerType === 'mouse'
    if (trayHoldTimerRef.current != null) window.clearTimeout(trayHoldTimerRef.current)
    if (event.pointerType !== 'mouse') {
      trayHoldTimerRef.current = window.setTimeout(() => {
        trayArmedRef.current = true
        trayHoldTimerRef.current = null
      }, 200)
    }
  }

  const startItemDrag = (sel: Selection, event: ReactPointerEvent) => {
    const current = layoutRef.current
    const item = (sel.wallId === 'island' ? current.island?.items : current.walls.find((w) => w.id === sel.wallId)?.items)?.find((i) => i.id === sel.itemId)
    if (!item) return
    setSelected(sel)
    setWallId(sel.wallId)
    beginDrag({ kind: 'item', wallId: sel.wallId, itemId: sel.itemId, widthIn: item.widthIn }, event)
  }

  const startOpeningDrag = (id: string, openingId: string, event: ReactPointerEvent) => {
    const opening = layoutRef.current.walls.find((w) => w.id === id)?.openings.find((o) => o.id === openingId)
    if (!opening) return
    setSelected({ wallId: id, itemId: openingId })
    setWallId(id)
    beginDrag({ kind: 'opening', wallId: id, openingId, widthIn: opening.widthIn }, event)
  }

  const placeTray = (sku: string) => {
    if (skipClickRef.current) {
      skipClickRef.current = false
      return
    }
    if (islandSelected) {
      patch(placeSkuOnIsland(layout, sku))
      return
    }
    if (!wall) return
    if (sku === 'FRIDGE36') {
      if (!fridgeBayCanPlace(layout, wall.id)) {
        setFridgeNotice(FRIDGE_BAY_SPACE_MESSAGE)
        return
      }
      setFridgeNotice(null)
      patch(placeFridgeBay(layout, wall.id))
      return
    }
    patch(applyDefaultWallFillers(placeSku(layout, wall.id, sku), wall.id))
  }

  const placeStep2 = (id: (typeof STEP2_TOOLS)[number]['id'] | (typeof BATH_STEP2_TOOLS)[number]['id']) => {
    if (!wall) return
    if (id === 'window') {
      patch(addOpening(layout, wall.id, { kind: 'window', offsetIn: 24, widthIn: 36, heightIn: 36, sillIn: 42 }))
      return
    }
    if (id === 'door') {
      patch(addOpening(layout, wall.id, { kind: 'door', offsetIn: 12, widthIn: 32, heightIn: 80, sillIn: 0 }))
      return
    }
    if (id === 'FRIDGE36') {
      if (!fridgeBayCanPlace(layout, wall.id)) {
        setFridgeNotice(FRIDGE_BAY_SPACE_MESSAGE)
        return
      }
      setFridgeNotice(null)
      patch(placeFridgeBay(layout, wall.id))
      return
    }
    if (id === 'HOOD30' || id === 'HOOD36') {
      const hoodWidth = id === 'HOOD36' ? 36 : 30
      const centered = hoodOffsetOverRange(wall, hoodWidth)
      patch(placeSku(layout, wall.id, id, 'upper', centered ?? undefined))
      return
    }
    patch(placeSku(layout, wall.id, id))
  }

  const jumpWarning = (message: string) => {
    const lower = message.toLowerCase()
    if (lower.includes('window') || lower.includes('door') || lower.includes('clearance') || lower.includes('walkway') || lower.includes('aisle')) {
      setStep(2)
      return
    }
    setStep(3)
  }

  return (
    <div className="app wizard">
      <header className="topbar no-print">
        <div>
          <p className="eyebrow">Highland Cabinetry · Shaker & Nano</p>
          <h1>Cabinet Layout</h1>
        </div>
        <div className="topbar-actions">
          <button type="button" className="copy-link-btn" data-testid="copy-link" onClick={() => { void copyShareLink() }}>
            {copiedLink ? 'Copied!' : (
              <>
                <span className="copy-full">Copy share link</span>
                <span className="copy-short">Copy link</span>
              </>
            )}
          </button>
        <div className="menu-wrap">
          <button type="button" className="menu-btn" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen}>
            Menu
          </button>
          {menuOpen && (
            <div className="menu menu-dropdown" role="menu">
              <button type="button" onClick={() => { saveProject(project); setSaved(listSavedLayouts()); setMenuOpen(false) }}>Save</button>
              <button type="button" onClick={() => downloadText(`${project.name || 'house'}.json`, exportProjectJson(project))}>Export JSON</button>
              <button type="button" onClick={() => fileRef.current?.click()}>Load JSON</button>
              <button type="button" onClick={() => requestSample(3)}>Load sample</button>
              <button type="button" onClick={() => requestFresh()}>Reset</button>
              {saved.map((row) => (
                <button key={row.id} type="button" onClick={() => { const loaded = loadProject(row.id); if (loaded) loadProjectIntoUi(loaded) }}>{row.name}</button>
              ))}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const input = e.target
              const file = input.files?.[0]
              input.value = ''
              if (!file) return
              try {
                loadProjectIntoUi(importProjectJson(await file.text()))
                setImportError('')
              } catch {
                setImportError('Could not import that file. Use a Highland layout or house project JSON export.')
              }
            }}
          />
        </div>
        </div>
      </header>
      {importError && <p className="import-error no-print" role="alert">{importError}</p>}
      {linkError && (
        <div className="link-banner error no-print" role="alert" data-testid="link-error">
          <p>Could not load layout from link: {linkError}</p>
          <button type="button" onClick={dismissLinkBanner}>Dismiss</button>
        </div>
      )}
      {copyError && (
        <div className="link-banner error no-print" role="alert" data-testid="copy-error">
          <p>{copyError}</p>
          <button type="button" onClick={() => setCopyError(null)}>Dismiss</button>
        </div>
      )}
      {linkBanner && !linkError && (
        <div className="link-banner no-print" data-testid="link-banner">
          <p>Loaded layout from link: "{linkBanner}"</p>
          <div className="choice-row">
            {previousProject && (
              <button type="button" onClick={restorePreviousLayout}>Restore previous layout</button>
            )}
            <button type="button" onClick={dismissLinkBanner}>Dismiss</button>
          </div>
        </div>
      )}
      {shareFallback && (
        <div className="link-banner no-print" data-testid="share-fallback">
          <p>Copy this layout link:</p>
          <input className="share-fallback-input" readOnly value={shareFallback} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" onClick={() => setShareFallback(null)}>Dismiss</button>
        </div>
      )}
      {pendingReset && (
        <div className="confirm-banner no-print" role="alertdialog" aria-label="Confirm room change">
          <p>{pendingReset.kind === 'delete-room' ? 'This room has placed cabinets, fillers, appliances, or openings. Delete it?' : 'This will clear placed cabinets, fillers, appliances, and openings.'}</p>
          <div className="choice-row">
            <button type="button" onClick={() => { setPendingReset(null); setUndoProject(null) }}>Keep current layout</button>
            <button type="button" className="primary" onClick={confirmPendingReset}>{pendingReset.kind === 'delete-room' ? 'Delete room' : 'Replace room'}</button>
          </div>
        </div>
      )}
      {undoProject && !pendingReset && (
        <div className="undo-banner no-print">
          <span>Room changed.</span>
          <button type="button" onClick={undoRoomChange}>Undo</button>
        </div>
      )}

      <nav className="stepper no-print" aria-label="Layout steps">
        {STEPS.map((item) => (
          <button key={item.id} type="button" className={step === item.id ? 'active' : ''} onClick={() => setStep(item.id)}>
            <span className="step-num">{item.id}</span>
            <span className="step-label">{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="room-tabs-bar no-print">
        <div className="room-tabs" data-testid="room-tabs">
          {project.rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              className={room.id === layout.id ? 'active' : ''}
              onClick={() => switchRoom(room.id)}
            >
              {room.name}
              {room.finish !== project.defaultFinish && <span className="room-tab-badge">{finishCode(room.finish)}</span>}
              {upperFinishOf(room) !== room.finish && <span className="room-tab-badge">{finishCode(upperFinishOf(room))} up</span>}
            </button>
          ))}
        </div>
        <div className="room-tabs-actions">
          <button type="button" className="add-room-btn" data-testid="add-room" onClick={openAddRoom} disabled={atRoomCap}>+ Add room</button>
          {atRoomCap && <span className="room-cap-hint" data-testid="room-cap-hint">Max 12 rooms per project</span>}
        </div>
      </div>
      {addRoomOpen && (
        <div className="panel add-room-panel no-print" data-testid="add-room-panel">
          <h2>Add room</h2>
          <div className="choice-row">
            {ADD_ROOM_KINDS.map((kind) => (
              <button
                key={kind.id}
                type="button"
                className={addRoomKind === kind.id ? 'active' : ''}
                onClick={() => {
                  setAddRoomKind(kind.id)
                  setAddRoomName(uniqueRoomName(project, defaultRoomName(kind.id)))
                }}
              >
                {kind.label}
              </button>
            ))}
          </div>
          <div className="room-grid">
            <label className="field"><span>Room name</span><input value={addRoomName} maxLength={120} onChange={(e) => setAddRoomName(e.target.value)} /></label>
            <label className="field">
              <span>Finish</span>
              <select value={addRoomFinish} onChange={(e) => setAddRoomFinish(e.target.value as Finish)}>
                {DOOR_STYLES.map((style) => <option key={style.code} value={style.finish}>{style.code} · {style.finish}</option>)}
              </select>
            </label>
          </div>
          <div className="choice-row">
            <button type="button" className="primary" onClick={confirmAddRoom}>Add room</button>
            <button type="button" onClick={() => setAddRoomOpen(false)}>Cancel</button>
          </div>
        </div>
      )}

      {step === 1 && (
        <section className="panel step-panel" data-testid="step-1">
          <h2>Room & Walls</h2>
          <p className="lead">Choose the room, set wall lengths, then continue to openings and cabinets.</p>
          {(layout.preset === 'bath-vanity' || layout.preset === 'single-wall' || layout.preset === 'l-shape' || layout.preset === 'u-shape' || layout.preset === 'galley' || layout.preset === 'kitchen-island' || layout.preset === 'custom') && (
          <div className="choice-row">
            <button type="button" className={roomKind === 'kitchen' ? 'active' : ''} onClick={() => applyShape(layout.preset === 'bath-vanity' ? 'l-shape' : shapeOf(layout), 'kitchen')}>Kitchen</button>
            <button type="button" className={roomKind === 'bath' ? 'active' : ''} onClick={() => applyShape('single-wall', 'bath')}>Bath Vanity</button>
          </div>
          )}
          {roomKind === 'kitchen' && layout.preset !== 'laundry' && layout.preset !== 'hallway' && layout.preset !== 'bar-area' && (
            <div className="shape-grid">
              {SHAPES.map((shape) => (
                <button key={shape.id} type="button" className={`shape-card ${shapeOf(layout) === shape.id ? 'active' : ''}`} onClick={() => applyShape(shape.id)}>
                  <span className={`shape-icon ${shape.id}`} aria-hidden="true" />
                  {shape.label}
                </button>
              ))}
            </div>
          )}
          <div className="choice-row">
            <button type="button" onClick={() => requestSample(1)}>Load sample layout</button>
            <button type="button" onClick={() => requestFresh()}>Start fresh</button>
            <button
              type="button"
              className={layout.preset === 'custom' && !layout.polygon ? 'active' : ''}
              onClick={() => patch(createLayoutFromPreset('custom', layout.name || 'Custom Room'))}
            >
              Custom Room
            </button>
            <button
              type="button"
              className={layout.polygon ? 'active' : ''}
              data-testid="custom-polygon"
              onClick={() => {
                const base = layout.polygon ? layout : createLayoutFromPreset('custom', layout.name || 'Angled Bath')
                setPolygonNotice(null)
                patch(setLayoutPolygon({ ...base, name: layout.name || 'Angled Bath', finish: layout.finish }, POLYGON_STARTERS[2].vertices))
              }}
            >
              Custom Polygon
            </button>
          </div>
          <div className="step1-grid">
          <div className="view-card outline-card">
            <PlanView
              key={`outline-${layout.id}-${viewEpoch}`}
              title="Room outline"
              zoomable
              layout={layout}
              selected={null}
              selectedWallId={wall?.id ?? ''}
              onSelectWall={setWallId}
              onSelectItem={() => undefined}
              outlineOnly
            />
          </div>
          <div className="step1-fields">
          <div className="room-grid">
            <label className="field"><span>House project</span><input value={project.name} maxLength={120} onChange={(e) => setProject(renameProject(project, e.target.value))} /></label>
            <label className="field"><span>Room name</span><input value={layout.name} maxLength={120} onChange={(e) => setProject(renameRoomInProject(project, layout.id, e.target.value))} /></label>
            <label className="field">
              <span>Lowers & island finish</span>
              <select value={layout.finish} onChange={(e) => setProject(setRoomFinish(project, layout.id, e.target.value as Finish))}>
                {DOOR_STYLES.map((style) => <option key={style.code} value={style.finish}>{style.code} · {style.finish}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Uppers finish</span>
              <select
                data-testid="upper-finish"
                value={layout.upperFinish && layout.upperFinish !== layout.finish ? layout.upperFinish : ''}
                onChange={(e) => setProject(setRoomUpperFinish(project, layout.id, e.target.value ? e.target.value as Finish : null))}
              >
                <option value="">Same as lowers</option>
                {DOOR_STYLES.map((style) => <option key={style.code} value={style.finish}>{style.code} · {style.finish}</option>)}
              </select>
            </label>
            <InchField label="Ceiling height" value={layout.room.ceilingHeightIn} onChange={(v) => patch({ ...layout, room: { ...layout.room, ceilingHeightIn: v } })} />
            <label className="field">
              <span>Upper height</span>
              <select value={layout.room.upperHeightIn} onChange={(e) => patch(switchUpperHeight(layout, Number(e.target.value) as UpperHeight))}>
                <option value={42}>42"</option>
                <option value={36}>36"</option>
                <option value={30}>30"</option>
              </select>
            </label>
            <InchField label="Backsplash" value={layout.room.backsplashGapIn} onChange={(v) => patch({ ...layout, room: { ...layout.room, backsplashGapIn: v } })} />
            <div className="field">
              <span>Delete room</span>
              <button type="button" disabled={project.rooms.length <= 1} onClick={requestDeleteRoom}>Delete this room</button>
            </div>
          </div>
          {layout.polygon && (
            <div className="polygon-editor" data-testid="polygon-editor">
              <h3>Custom polygon</h3>
              <p className="muted">Edit corner points in inches. Walls follow the outline, and cabinets face into the room.</p>
              <div className="choice-row">
                {POLYGON_STARTERS.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => {
                      setPolygonNotice(null)
                      patch(setLayoutPolygon(layout, starter.vertices))
                    }}
                  >
                    {starter.label}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={layout.polygon.length >= 12}
                  onClick={() => {
                    const vertices = layout.polygon
                    if (!vertices) return
                    const last = vertices[vertices.length - 1]
                    const first = vertices[0]
                    const next = [...vertices, { x: (last.x + first.x) / 2, y: (last.y + first.y) / 2 }]
                    const error = polygonValidationError(snapPolygonVertices(next))
                    if (error) {
                      setPolygonNotice({ roomId: layout.id, message: error })
                      return
                    }
                    setPolygonNotice(null)
                    patch(addPolygonCorner(layout))
                  }}
                >
                  Add corner
                </button>
              </div>
              {polygonNotice?.roomId === layout.id && <p className="cap-note" data-testid="polygon-notice">{polygonNotice.message}</p>}
              <div className="room-grid">
                {layout.polygon.map((vertex, index) => (
                  <div key={`corner-${index}`} className="wall-edit">
                    <InchField
                      label={`Corner ${index + 1} X`}
                      value={vertex.x}
                      onChange={(v) => {
                        const next = layout.polygon!.map((corner, cornerIndex) => (cornerIndex === index ? { ...corner, x: v } : corner))
                        const error = polygonValidationError(snapPolygonVertices(next))
                        if (error) {
                          setPolygonNotice({ roomId: layout.id, message: error })
                          return
                        }
                        setPolygonNotice(null)
                        patch(updatePolygonCorner(layout, index, { x: v }))
                      }}
                    />
                    <InchField
                      label={`Corner ${index + 1} Y`}
                      value={vertex.y}
                      onChange={(v) => {
                        const next = layout.polygon!.map((corner, cornerIndex) => (cornerIndex === index ? { ...corner, y: v } : corner))
                        const error = polygonValidationError(snapPolygonVertices(next))
                        if (error) {
                          setPolygonNotice({ roomId: layout.id, message: error })
                          return
                        }
                        setPolygonNotice(null)
                        patch(updatePolygonCorner(layout, index, { y: v }))
                      }}
                    />
                    <button
                      type="button"
                      disabled={layout.polygon!.length <= 3}
                      onClick={() => {
                        const next = layout.polygon!.filter((_, cornerIndex) => cornerIndex !== index)
                        const error = polygonValidationError(snapPolygonVertices(next))
                        if (error) {
                          setPolygonNotice({ roomId: layout.id, message: error })
                          return
                        }
                        setPolygonNotice(null)
                        patch(removePolygonCorner(layout, index))
                      }}
                    >
                      Remove corner
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="room-grid">
            {layout.walls.map((w) => (
              <div key={w.id} className="wall-edit">
                <label className="field"><span>Wall name</span><input value={w.name} maxLength={120} onChange={(e) => patch(renameWall(layout, w.id, e.target.value))} /></label>
                {!layout.polygon && <InchField label={`${w.name} length`} value={w.lengthIn} min={12} onChange={(v) => patch(setWallLength(layout, w.id, v))} />}
                {layout.polygon && <p className="muted">{w.name} · {formatInches(w.lengthIn)}</p>}
              </div>
            ))}
            {layout.island?.enabled && (
              <>
                <InchField label="Island width" value={layout.island.widthIn} min={24} onChange={(v) => patch(setIslandSize(layout, v, layout.island!.depthIn))} />
                <InchField label="Island depth" value={layout.island.depthIn} min={24} onChange={(v) => patch(setIslandSize(layout, layout.island!.widthIn, v))} />
                <InchField label="Island X" value={layout.island.xIn} min={0} onChange={(v) => patch(setIslandPosition(layout, v, layout.island!.yIn))} />
                <InchField label="Island Y" value={layout.island.yIn} min={0} onChange={(v) => patch(setIslandPosition(layout, layout.island!.xIn, v))} />
                <div className="field">
                  <span>Island orientation</span>
                  <button type="button" onClick={() => patch(rotateIsland(layout))}>Rotate 90°</button>
                  <span className="muted">{islandOrientationLabel(layout.island)}</span>
                </div>
                <label className="field">
                  <span>Back panel — PNL</span>
                  <input
                    type="checkbox"
                    data-testid="back-panel"
                    checked={Boolean(layout.island.backPanel)}
                    onChange={(event) => patch(setIslandBackPanel(layout, event.target.checked))}
                  />
                </label>
              </>
            )}
          </div>
          </div>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="step-panel" data-testid="step-2">
          <div className="panel">
            <h2>Windows, Doors & Appliances</h2>
            <p className="lead">Place openings and appliances first. Drag along the wall or type inches from the corner.</p>
            <div className="wall-row">
              {layout.walls.map((w) => (
                <button key={w.id} type="button" className={w.id === wall?.id ? 'active' : ''} onClick={() => { setWallId(w.id); setSelected(null) }}>{w.name}</button>
              ))}
            </div>
            <div className="tool-row">
              {STEP2_TOOLS.map((tool) => (
                <button key={tool.id} type="button" onClick={() => placeStep2(tool.id)}>{tool.label}</button>
              ))}
              {layout.preset === 'bath-vanity' && BATH_STEP2_TOOLS.map((tool) => (
                <button key={tool.id} type="button" onClick={() => placeStep2(tool.id)}>{tool.label}</button>
              ))}
            </div>
            {fridgeNotice && <p className="cap-note" data-testid="fridge-bay-notice">{fridgeNotice}</p>}
          </div>
          <div className="views">
            <div className="view-card">
              <PlanView
                key={`plan-lower-${layout.id}-${viewEpoch}`}
                title="Top-Down · Base"
                layer="lower"
                zoomable
                layout={layout}
                selected={selected}
                selectedWallId={wall?.id ?? ''}
                onSelectWall={setWallId}
                onSelectItem={setSelected}
                ghost={ghost}
                badge={badge}
                onSvgChange={(node) => { planLowerSvgRef.current = node }}
                onItemPointerDown={startItemDrag}
                onOpeningPointerDown={startOpeningDrag}
                onCancelDrag={cancelDrag}
              />
            </div>
            <div className="view-card">
              {wall && (
                <ElevationView
                  key={`elev-${wall.id}-${viewEpoch}`}
                  title={`Elevation · ${wall.name}`}
                  zoomable
                  layout={layout}
                  wall={wall}
                  selected={selected}
                  onSelectItem={setSelected}
                  ghost={ghost}
                  badge={badge}
                  onSvgChange={(node) => { elevRef.current = node }}
                  onItemPointerDown={startItemDrag}
                  onOpeningPointerDown={startOpeningDrag}
                  onCancelDrag={cancelDrag}
                />
              )}
            </div>
          </div>
          {(selectedItem || selectedOpening) && wall && (
            <div className="panel selected-bar">
              {selectedItem && (
                <>
                  <strong>{selectedItem.sku}</strong>
                  <InchField label="Inches from corner" value={selectedItem.offsetIn} live onChange={(v) => patch(setItemOffset(layout, wall.id, selectedItem.id, v))} />
                  <button type="button" onClick={() => patch(moveItem(layout, wall.id, selectedItem.id, -1))}>Left</button>
                  <button type="button" onClick={() => patch(moveItem(layout, wall.id, selectedItem.id, 1))}>Right</button>
                  <button type="button" onClick={() => { patch(deleteItem(layout, wall.id, selectedItem.id)); setSelected(null) }}>Delete</button>
                </>
              )}
              {selectedOpening && (
                <>
                  <strong>{selectedOpening.kind === 'window' ? 'Window' : 'Doorway'}</strong>
                  <InchField label="Inches from corner" value={selectedOpening.offsetIn} live onChange={(v) => patch(updateOpening(layout, wall.id, selectedOpening.id, { offsetIn: v }))} />
                  <InchField label="Width" value={selectedOpening.widthIn} live onChange={(v) => patch(updateOpening(layout, wall.id, selectedOpening.id, { widthIn: v }))} />
                  {selectedOpening.kind === 'window' && <InchField label="Sill height" value={selectedOpening.sillIn} live onChange={(v) => patch(updateOpening(layout, wall.id, selectedOpening.id, { sillIn: v }))} />}
                  {selectedOpening.kind === 'door' && (
                    <label className="field">
                      <span>Door swing</span>
                      <select
                        data-testid="door-swing"
                        value={doorSwingChoice(selectedOpening)}
                        onChange={(e) => patch(updateOpening(layout, wall.id, selectedOpening.id, doorSwingPatch(e.target.value)))}
                      >
                        <option value="none">Cased opening / none</option>
                        <option value="in-start">Inswing (hinge at wall start)</option>
                        <option value="in-end">Inswing (hinge at wall end)</option>
                        <option value="out-start">Outswing (hinge at wall start)</option>
                        <option value="out-end">Outswing (hinge at wall end)</option>
                      </select>
                    </label>
                  )}
                  <button type="button" onClick={() => { patch(removeOpening(layout, wall.id, selectedOpening.id)); setSelected(null) }}>Delete</button>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {step === 3 && (
        <section className="step-panel" data-testid="step-3">
          <div className="panel">
            <h2>Cabinets & Fillers</h2>
            <p className="lead">Drag from the tray onto a wall, or tap an item to place it in the next open run.</p>
            <p className="finish-badges" data-testid="step3-finishes">
              <span className="finish-badge">Lowers {finishCode(layout.finish)}</span>
              <span className="finish-badge">Uppers {finishCode(upperFinishOf(layout))}</span>
            </p>
            <div className="wall-row">
              {layout.walls.map((w) => (
                <button key={w.id} type="button" className={!islandSelected && w.id === wall?.id ? 'active' : ''} onClick={() => { setWallId(w.id); setSelected(null) }}>{w.name}</button>
              ))}
              {layout.island?.enabled && <button type="button" className={islandSelected ? 'active' : ''} onClick={() => { setWallId('island'); setSelected(null) }}>Island</button>}
            </div>
            {islandSelected && layout.island && (
              <div className="choice-row" style={{ marginTop: 8 }}>
                <button type="button" onClick={() => patch(rotateIsland(layout))}>Rotate island 90°</button>
                <span className="muted">{islandOrientationLabel(layout.island)}</span>
              </div>
            )}
          </div>
          {lowerMath && (
            <div className="mathbar" data-testid="filler-math">
              <div className={lowerMath.over ? 'over' : ''}>{formatRunReadout('Lower', lowerMath, islandSelected ? 'Island' : 'Wall')}</div>
              {upperMath && <div className={upperMath.over ? 'over' : ''}>{formatRunReadout('Upper', upperMath)}</div>}
              <div className="math-actions">
                <button type="button" onClick={() => { if (islandSelected) patch(fillIslandGap(layout)); else if (wall) patch(fillRemainingGap(applyDefaultWallFillers(layout, wall.id), wall.id, 'lower')) }}>Fill remaining gap · lower</button>
                {wall && <button type="button" onClick={() => patch(fillRemainingGap(applyDefaultWallFillers(layout, wall.id), wall.id, 'upper'))}>Fill remaining gap · upper</button>}
                <button type="button" onClick={() => patch(applyDefaultWallFillers(layout))}>Add 1" wall fillers</button>
                {wall && !islandSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!fridgeBayCanPlace(layout, wall.id)) {
                        setFridgeNotice(FRIDGE_BAY_SPACE_MESSAGE)
                        return
                      }
                      setFridgeNotice(null)
                      patch(placeFridgeBay(layout, wall.id))
                    }}
                  >
                    Add 39" fridge bay
                  </button>
                )}
              </div>
              {capNotice && <p className="cap-note">{capNotice}</p>}
              {fridgeNotice && <p className="cap-note" data-testid="fridge-bay-notice">{fridgeNotice}</p>}
            </div>
          )}
          <div className="views views-stack">
            <div className="view-card">
              <PlanView
                key={`plan-lower-${layout.id}-${viewEpoch}`}
                title="Top-Down · Base"
                layer="lower"
                zoomable
                layout={layout}
                selected={selected}
                selectedWallId={hostId}
                onSelectWall={setWallId}
                onSelectItem={setSelected}
                ghost={ghost}
                badge={badge}
                onSvgChange={(node) => { planLowerSvgRef.current = node }}
                onItemPointerDown={startItemDrag}
                onOpeningPointerDown={startOpeningDrag}
                onCancelDrag={cancelDrag}
              />
            </div>
            <div className="view-card">
              <PlanView
                key={`plan-upper-${layout.id}-${viewEpoch}`}
                title="Top-Down · Uppers"
                layer="upper"
                zoomable
                layout={layout}
                selected={selected}
                selectedWallId={hostId}
                onSelectWall={setWallId}
                onSelectItem={setSelected}
                ghost={ghost}
                badge={badge}
                onSvgChange={(node) => { planUpperSvgRef.current = node }}
                onItemPointerDown={startItemDrag}
                onOpeningPointerDown={startOpeningDrag}
                onCancelDrag={cancelDrag}
              />
            </div>
            <div className="view-card">
              {activeWall && (
                <ElevationView
                  key={`elev-${activeWall.id}-${viewEpoch}`}
                  title={islandSelected && layout.island?.backPanel ? 'Island Elevation · BACK PNL' : islandSelected ? 'Island Elevation' : 'Wall Elevation'}
                  zoomable
                  layout={layout}
                  wall={activeWall}
                  selected={selected}
                  onSelectItem={setSelected}
                  ghost={ghost}
                  badge={badge}
                  onSvgChange={(node) => { elevRef.current = node }}
                  onItemPointerDown={startItemDrag}
                  onOpeningPointerDown={startOpeningDrag}
                  onCancelDrag={cancelDrag}
                />
              )}
            </div>
          </div>
          {selectedItem && hostId && (
            <div className="panel selected-bar">
              <strong>{selectedItem.sku} · {formatInches(selectedItem.widthIn)}</strong>
              <button type="button" onClick={() => patch(moveItem(layout, hostId, selectedItem.id, -1))}>Left</button>
              <button type="button" onClick={() => patch(moveItem(layout, hostId, selectedItem.id, 1))}>Right</button>
              <InchField label="Offset" value={selectedItem.offsetIn} live onChange={(v) => patch(setItemOffset(layout, hostId, selectedItem.id, v))} />
              {(selectedItem.stockSku || selectedItem.sku.startsWith('CUT-')) && (
                <InchField label="Filler width" value={selectedItem.cutWidthIn ?? selectedItem.widthIn} min={0.5} max={6} live onChange={(v) => patch(setCustomFillerWidth(layout, hostId, selectedItem.id, v))} />
              )}
              <label className="field">
                <span>End panel (left) — DEP</span>
                <input
                  type="checkbox"
                  data-testid="end-panel-left"
                  checked={Boolean(selectedItem.endPanelLeft)}
                  onChange={(event) => patch(setItemEndPanel(layout, hostId, selectedItem.id, 'left', event.target.checked))}
                />
              </label>
              <label className="field">
                <span>End panel (right) — DEP</span>
                <input
                  type="checkbox"
                  data-testid="end-panel-right"
                  checked={Boolean(selectedItem.endPanelRight)}
                  onChange={(event) => patch(setItemEndPanel(layout, hostId, selectedItem.id, 'right', event.target.checked))}
                />
              </label>
              <button type="button" onClick={() => { patch(deleteItem(layout, hostId, selectedItem.id)); setSelected(null) }}>Delete</button>
            </div>
          )}
          <div className="panel tray">
            <h3>Cabinet & Filler Tray</h3>
            <div className="choice-row">
              {(['Base', 'Wall', 'Tall', 'Vanity', 'Bath Fixtures', 'Fillers'] as TrayTab[]).map((tab) => (
                <button key={tab} type="button" className={trayTab === tab ? 'active' : ''} onClick={() => setTrayTab(tab)}>{tab === 'Wall' ? 'Wall/Uppers' : tab === 'Fillers' ? 'Fillers & Panels' : tab}</button>
              ))}
              {trayTab === 'Wall' && (
                <button type="button" className={allWallHeights ? 'active' : ''} onClick={() => setAllWallHeights((v) => !v)}>
                  {allWallHeights ? 'All heights' : `${layout.room.upperHeightIn}" + corners`}
                </button>
              )}
            </div>
            <div className="room-grid">
              <label className="field"><span>Search</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="SKU or keyword" /></label>
              <label className="field"><span>Width filter</span><input value={widthFilter} onChange={(e) => setWidthFilter(e.target.value)} placeholder='e.g. 36' /></label>
              <label className="field"><span>Custom filler</span><input value={customFill} onChange={(e) => setCustomFill(e.target.value)} /></label>
              <button type="button" onClick={() => { const n = parseInches(customFill); if (n == null) return; try { if (islandSelected) patch(placeIslandFiller(layout, n)); else if (wall) patch(placeCustomFiller(layout, wall.id, n, 'lower')) } catch { /* keep the current layout if the cut width is out of range */ } }}>Add cut filler</button>
            </div>
            <div className="filler-grid">
              {STANDARD_FILLER_SKUS.map((sku) => (
                <button key={sku} type="button" onClick={() => { if (islandSelected) { if (!sku.startsWith('WF')) patch(placeIslandFiller(layout, 0, sku)) } else if (wall) patch(placeStandardFiller(layout, wall.id, sku, sku.startsWith('WF') ? 'upper' : 'lower')) }}>{sku}</button>
              ))}
            </div>
            <div className="sku-list">
              {trayItems.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  className="sku-row"
                  onClick={() => placeTray(item.code)}
                  onPointerDown={(e) => {
                    beginDrag({ kind: 'tray', sku: item.code, widthIn: item.widthIn ?? 12, run: item.placement === 'upper' ? 'upper' : 'lower' }, e, false)
                  }}
                >
                  <strong>{item.code}</strong>
                  <span>{item.description}</span>
                  <em>{skuDimsLabel(item)}</em>
                </button>
              ))}
            </div>
            <p className="muted">Tap a tray item to place it in the next open run. On a phone, swipe to scroll, or press and hold to drag onto the plan or elevation.</p>
          </div>
        </section>
      )}

      {step === 4 && (
        <section className="step-panel" data-testid="step-4">
          <div className={`panel check-card ${blocking.length === 0 ? 'clear' : ''}`}>
            <h2>Warning & Clearance Check</h2>
            {blocking.length === 0 ? <p className="all-clear">All clear · 0 warnings</p> : (
              <ul className="warnings">
                {blocking.map((w) => (
                  <li key={w.id}>
                    <button type="button" className="linkish" onClick={() => jumpWarning(w.message)}>{w.message}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="panel crew-actions">
            <h2>Printable 2D Crew Sheet</h2>
            <p className="lead">Print the plan, wall elevations, dimensions, and appliance callouts for the crew.</p>
            <div className="print-options" data-testid="print-options">
              <label><input type="checkbox" checked={crewBw} onChange={(event) => setCrewBw(event.target.checked)} /> Crew B&amp;W Printout</label>
              <label><input type="checkbox" checked={skipEmptyElevations} onChange={(event) => setSkipEmptyElevations(event.target.checked)} /> Skip empty wall elevations</label>
              <label><input type="checkbox" checked={includePartsList} onChange={(event) => setIncludePartsList(event.target.checked)} /> Include Parts List &amp; Filler Cut List</label>
            </div>
            <button type="button" onClick={() => window.print()}>Print 2D Crew Sheet</button>
          </div>
          <div className="views views-stack">
            <div className="view-card">
              <PlanView
                title="Top-Down · Base"
                layer="lower"
                layout={layout}
                selected={null}
                selectedWallId=""
                onSelectWall={() => undefined}
                onSelectItem={() => undefined}
                zoomable={false}
              />
            </div>
            {roomHasUpperItems(layout) && (
            <div className="view-card">
              <PlanView
                title="Top-Down · Uppers"
                layer="upper"
                layout={layout}
                selected={null}
                selectedWallId=""
                onSelectWall={() => undefined}
                onSelectItem={() => undefined}
                zoomable={false}
              />
            </div>
            )}
          </div>
          <Step4Order
            project={project}
            layout={layout}
            orderScope={orderScope}
            onOrderScope={setOrderScope}
            onTrimChange={(roomId, trim) => setProject({
              ...project,
              rooms: project.rooms.map((room) => (room.id === roomId ? { ...room, trim: trim.length > 0 ? trim : undefined } : room)),
            })}
            applianceRows={applianceRows}
            fixtureRows={fixtureRows}
          />
        </section>
      )}

      <footer className="wizard-nav no-print">
        <button type="button" disabled={step === 1} onClick={() => setStep((s) => (s > 1 ? ((s - 1) as Step) : s))}>Back</button>
        <button type="button" className="primary" disabled={step === 4} onClick={() => setStep((s) => (s < 4 ? ((s + 1) as Step) : s))}>Next</button>
      </footer>

      <section className={`print-sheet${crewBw ? ' crew-bw' : ''}`}>
        {project.rooms.map((room, roomIndex) => {
          const planPage = planPrintOrientation(room) === 'portrait' ? 'print-diagram portrait-plan' : 'print-diagram'
          return (
          <div key={room.id} className="print-room">
            <div className={planPage}>
              {roomIndex === 0 && (
                <>
                  <h1>{project.name}</h1>
                  <p className="print-meta">{project.rooms.length} room{project.rooms.length === 1 ? '' : 's'} · Default finish {project.defaultFinish}</p>
                </>
              )}
              <h2>{room.name}</h2>
              <p className="print-meta">{finishCode(room.finish)} · {room.finish}{upperFinishOf(room) !== room.finish ? ` · Uppers ${finishCode(upperFinishOf(room))} · ${upperFinishOf(room)}` : ''} · Ceiling {formatInches(room.room.ceilingHeightIn)} · Uppers {formatInches(room.room.upperHeightIn)}</p>
              <h3>Top-Down · Base</h3>
              <PlanView layout={room} selected={null} selectedWallId="" onSelectWall={() => undefined} onSelectItem={() => undefined} zoomable={false} layer="lower" crewBw={crewBw} />
            </div>
            {roomHasUpperItems(room) && (
              <div className={planPage}>
                <h2>{room.name} · Top-Down · Uppers</h2>
                <PlanView layout={room} selected={null} selectedWallId="" onSelectWall={() => undefined} onSelectItem={() => undefined} zoomable={false} layer="upper" crewBw={crewBw} />
              </div>
            )}
            {printElevationWalls(room.walls, skipEmptyElevations).map((w) => (
              <div key={w.id} className="print-diagram">
                <h2>{room.name} · {w.name} Elevation</h2>
                <ElevationView layout={room} wall={w} selected={null} onSelectItem={() => undefined} zoomable={false} crewBw={crewBw} />
                <p className="print-caption">
                  {w.items.map((item) => `${item.sku} @ ${formatInches(item.offsetIn)}`).join(' · ') || 'No cabinets'}
                  {w.openings.length > 0 ? ` · ${w.openings.map((op) => `${op.kind} ${formatInches(op.widthIn)} @ ${formatInches(op.offsetIn)}`).join(' · ')}` : ''}
                </p>
              </div>
            ))}
            {room.island?.enabled && (
              <div className="print-diagram">
                <h2>{room.name} · Island Elevation{room.island.backPanel ? ' · BACK PNL' : ''}</h2>
                <ElevationView layout={room} wall={islandAsWall(room.island)} selected={null} onSelectItem={() => undefined} zoomable={false} crewBw={crewBw} />
                <p className="print-caption">Island {formatInches(room.island.widthIn)} × {formatInches(room.island.depthIn)} · {islandOrientationLabel(room.island)}{room.island.backPanel ? ' · BACK PNL' : ''}: {room.island.items.map((item) => `${item.sku} @ ${formatInches(item.offsetIn)}`).join(' · ') || 'No cabinets'}</p>
              </div>
            )}
          </div>
          )
        })}
        {includePartsList && (
        <div className="print-parts">
          <h2>Whole-house parts & filler cut list</h2>
          <table>
            <thead><tr><th>Finish</th><th>Portal SKU</th><th>Catalog SKU</th><th>Qty</th><th>Rooms</th><th>Notes</th></tr></thead>
            <tbody>
              {projectBom.map((row) => (
                <tr key={`p-${row.finish}-${row.portalSku}-${row.notes.join()}`}><td>{row.finish}</td><td>{row.portalSku}</td><td>{row.catalogSku}</td><td>{row.qty}</td><td>{row.roomBreakdown}</td><td>{row.notes.join('; ') || row.description}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>
    </div>
  )
}
