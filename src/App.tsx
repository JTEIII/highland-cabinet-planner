import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ElevationView } from './components/ElevationView'
import { InchField } from './components/InchField'
import { PlanView } from './components/PlanView'
import { applianceBom, bathFixtureBom, bomToCsv, bomToTsv, buildBom, highlandOrderBom } from './lib/bom'
import { skuDimsLabel } from './lib/catalog'
import { collectWarnings } from './lib/collisions'
import { fillerCapNotice, STANDARD_FILLER_SKUS } from './lib/fillers'
import {
  islandAsWall,
  islandOrientationLabel,
  largestGap,
  planGhostRunsForItem,
  planGhostRunsForSku,
  runMath,
  snapAlongRun,
  type PlanGhost,
} from './lib/geometry'
import { formatInches, parseInches } from './lib/inches'
import { formatRunReadout } from './lib/readout'
import {
  addOpening,
  deleteItem,
  fillRemainingGap,
  moveItem,
  placeCustomFiller,
  placeIslandFiller,
  placeSku,
  placeSkuOnIsland,
  placeStandardFiller,
  removeOpening,
  setCustomFillerWidth,
  setItemOffset,
  switchUpperHeight,
  updateOpening,
} from './lib/layout'
import { createLayoutFromPreset, renameWall, rotateIsland, setIslandPosition, setIslandSize, setWallLength } from './lib/rooms'
import { createSampleLShape } from './lib/sample'
import { buildShareUrl, decodeLayoutFromUrlOrToken } from './lib/shareLink'
import {
  autosaveLayout,
  clearPreLinkBackup,
  downloadText,
  exportLayoutJson,
  importLayoutJson,
  layoutHasWork,
  listSavedLayouts,
  loadActiveLayout,
  loadLayout,
  loadPreLinkBackup,
  rememberPreLinkBackup,
  saveLayout,
} from './lib/storage'
import { filterTrayItems, type TrayTab } from './lib/tray'
import {
  DOOR_STYLES,
  type Finish,
  type Layout,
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
] as const

const BATH_STEP2_TOOLS = [
  { id: 'TOILET', label: 'Toilet' },
  { id: 'TUB60', label: 'Tub 60"' },
  { id: 'TUB30', label: 'Alcove Tub' },
  { id: 'SHOWER36', label: 'Shower 36"' },
  { id: 'SHOWER60', label: 'Shower 60"' },
] as const

function freshLayout(): Layout {
  return createLayoutFromPreset('single-wall', 'New kitchen')
}

function shapeOf(layout: Layout): ShapeId {
  if (layout.island?.enabled) return 'island'
  if (layout.preset === 'l-shape' || layout.preset === 'u-shape' || layout.preset === 'galley' || layout.preset === 'single-wall') {
    return layout.preset
  }
  return 'single-wall'
}

interface LinkBoot {
  layout: Layout
  step: Step
  roomKind: RoomKind
  wallId: string
  trayTab: TrayTab
  linkBanner: string | null
  linkError: string | null
  previousLayout: Layout | null
}

function bootFromStorage(layout: Layout, extras: Partial<LinkBoot> = {}): LinkBoot {
  return {
    layout,
    step: 1,
    roomKind: layout.preset === 'bath-vanity' ? 'bath' : 'kitchen',
    wallId: layout.walls[0]?.id ?? '',
    trayTab: layout.preset === 'bath-vanity' ? 'Vanity' : 'Base',
    linkBanner: null,
    linkError: null,
    previousLayout: null,
    ...extras,
  }
}

function clearLayoutHash(): void {
  if (typeof window === 'undefined') return
  if (!window.location.hash.includes('layout=')) return
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

function bootFromHash(): LinkBoot {
  const local = loadActiveLayout() ?? freshLayout()
  const backup = loadPreLinkBackup()
  if (typeof window === 'undefined' || !window.location.hash.includes('layout=')) {
    if (backup) {
      return bootFromStorage(local, {
        step: 3,
        linkBanner: local.name,
        previousLayout: backup,
      })
    }
    return bootFromStorage(local)
  }
  const decoded = decodeLayoutFromUrlOrToken(window.location.href)
  if (!decoded.ok) return bootFromStorage(local, { linkError: decoded.error.message, previousLayout: backup })
  const previous = rememberPreLinkBackup(local) ?? backup
  autosaveLayout(decoded.layout)
  return bootFromStorage(decoded.layout, {
    step: 3,
    linkBanner: decoded.layout.name,
    previousLayout: previous,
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
  const [layout, setLayout] = useState<Layout>(boot.layout)
  const [step, setStep] = useState<Step>(boot.step)
  const [roomKind, setRoomKind] = useState<RoomKind>(boot.roomKind)
  const [wallId, setWallId] = useState(boot.wallId)
  const [selected, setSelected] = useState<Selection | null>(null)
  const [query, setQuery] = useState('')
  const [trayTab, setTrayTab] = useState<TrayTab>(boot.trayTab)
  const [widthFilter, setWidthFilter] = useState('')
  const [allWallHeights, setAllWallHeights] = useState(false)
  const [pendingReset, setPendingReset] = useState<PendingReset | null>(null)
  const [undoLayout, setUndoLayout] = useState<Layout | null>(null)
  const [customFill, setCustomFill] = useState('1.5')
  const [saved, setSaved] = useState(listSavedLayouts())
  const [importError, setImportError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [linkBanner, setLinkBanner] = useState<string | null>(boot.linkBanner)
  const [linkError, setLinkError] = useState<string | null>(boot.linkError)
  const [previousLayout, setPreviousLayout] = useState<Layout | null>(boot.previousLayout)
  const [copiedLink, setCopiedLink] = useState(false)
  const [viewEpoch, setViewEpoch] = useState(0)
  const [shareFallback, setShareFallback] = useState<string | null>(null)
  const [badge, setBadge] = useState<string | null>(null)
  const [ghost, setGhost] = useState<PlanGhost | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const planLowerSvgRef = useRef<SVGSVGElement>(null)
  const planUpperSvgRef = useRef<SVGSVGElement>(null)
  const elevRef = useRef<SVGSVGElement>(null)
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
    layoutRef.current = layout
    wallIdRef.current = wallId
  }, [layout, wallId])

  const islandSelected = wallId === 'island' && Boolean(layout.island?.enabled)
  const wall = islandSelected ? undefined : layout.walls.find((w) => w.id === wallId) ?? layout.walls[0]
  const islandWall = islandSelected && layout.island ? islandAsWall(layout.island) : null
  const hostId = islandSelected ? 'island' : wall?.id ?? ''
  const activeWall = islandWall ?? wall
  const warnings = useMemo(() => collectWarnings(layout), [layout])
  const blocking = warnings.filter((w) => w.severity !== 'info')
  const bom = useMemo(() => buildBom(layout), [layout])
  const orderBom = useMemo(() => highlandOrderBom(bom), [bom])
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
    autosaveLayout(layout)
  }, [layout])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])

  const patch = (next: Layout) => {
    setUndoLayout(null)
    setPreviousLayout(null)
    clearPreLinkBackup()
    setLayout(next)
  }

  const loadLayoutIntoUi = (next: Layout, nextStep: Step = step, rememberUndo = false) => {
    setViewEpoch((epoch) => epoch + 1)
    setUndoLayout(rememberUndo ? layout : null)
    setLayout(next)
    setWallId(next.walls[0]?.id ?? '')
    setSelected(null)
    setRoomKind(next.preset === 'bath-vanity' ? 'bath' : 'kitchen')
    setTrayTab(next.preset === 'bath-vanity' ? 'Vanity' : 'Base')
    setStep(nextStep)
    setMenuOpen(false)
    setPendingReset(null)
    setLinkBanner(null)
    setPreviousLayout(null)
    setLinkError(null)
    clearPreLinkBackup()
  }

  const dismissLinkBanner = () => {
    setLinkBanner(null)
    setPreviousLayout(null)
    setLinkError(null)
    clearPreLinkBackup()
  }

  const restorePreviousLayout = () => {
    if (!previousLayout) return
    loadLayoutIntoUi(previousLayout, 3)
  }

  const copyShareLink = async () => {
    let url = ''
    try {
      url = buildShareUrl(layout, `${window.location.origin}${window.location.pathname}`)
    } catch {
      setLinkError('Could not build a share link for this layout.')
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
      const decoded = decodeLayoutFromUrlOrToken(window.location.href)
      if (!decoded.ok) {
        setLinkError(decoded.error.message)
        return
      }
      const previous = rememberPreLinkBackup(layoutRef.current)
      autosaveLayout(decoded.layout)
      setViewEpoch((epoch) => epoch + 1)
      setUndoLayout(null)
      setLayout(decoded.layout)
      setWallId(decoded.layout.walls[0]?.id ?? '')
      setSelected(null)
      setRoomKind(decoded.layout.preset === 'bath-vanity' ? 'bath' : 'kitchen')
      setTrayTab(decoded.layout.preset === 'bath-vanity' ? 'Vanity' : 'Base')
      setStep(3)
      setMenuOpen(false)
      setPendingReset(null)
      setLinkError(null)
      setLinkBanner(decoded.layout.name)
      setPreviousLayout(previous)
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
    loadLayoutIntoUi(next, 1, false)
  }

  const requestFresh = () => {
    setMenuOpen(false)
    if (layoutHasWork(layout)) {
      setPendingReset({ kind: 'fresh' })
      return
    }
    loadLayoutIntoUi(freshLayout(), 1, false)
  }

  const requestSample = (nextStep: Step) => {
    setMenuOpen(false)
    if (layoutHasWork(layout)) {
      setPendingReset({ kind: 'sample', step: nextStep })
      return
    }
    loadLayoutIntoUi(createSampleLShape(), nextStep, false)
  }

  const confirmPendingReset = () => {
    if (!pendingReset) return
    if (pendingReset.kind === 'shape') {
      const next = buildShapeLayout(pendingReset.shape, pendingReset.roomKind, layout)
      if (next) loadLayoutIntoUi(next, 1, layoutHasWork(layout))
      return
    }
    if (pendingReset.kind === 'fresh') {
      loadLayoutIntoUi(freshLayout(), 1, layoutHasWork(layout))
      return
    }
    loadLayoutIntoUi(createSampleLShape(), pendingReset.step, layoutHasWork(layout))
  }

  const undoRoomChange = () => {
    if (!undoLayout) return
    loadLayoutIntoUi(undoLayout, 1)
    setUndoLayout(null)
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
      return snapAlongRun(pt.x - 10 - widthIn / 2, widthIn, host.lengthIn, anchors)
    }
    for (const svg of [planLowerSvgRef.current, planUpperSvgRef.current]) {
      if (hitSvg(svg, clientX, clientY) && svg) {
        const pt = svgPoint(svg, clientX, clientY)
        if (!pt) return null
        const along = (pt.x - host.originX) * host.dirX + (pt.y - host.originY) * host.dirY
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
    setUndoLayout(null)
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
          setUndoLayout(null)
          setLayout((prev) => {
            if (wallIdRef.current === 'island') return placeSkuOnIsland(prev, drag.sku, offset)
            const id = hostWall(prev, wallIdRef.current)?.id
            return id ? placeSku(prev, id, drag.sku, drag.run, offset) : prev
          })
        }
        return
      }
      if (offset != null) applyDragOffset(drag, offset)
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
    patch(placeSku(layout, wall.id, sku))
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
            <div className="menu" role="menu">
              <button type="button" onClick={() => { saveLayout(layout); setSaved(listSavedLayouts()); setMenuOpen(false) }}>Save</button>
              <button type="button" onClick={() => downloadText(`${layout.name || 'layout'}.json`, exportLayoutJson(layout))}>Export JSON</button>
              <button type="button" onClick={() => fileRef.current?.click()}>Load JSON</button>
              <button type="button" onClick={() => requestSample(3)}>Load sample</button>
              <button type="button" onClick={() => requestFresh()}>Reset</button>
              {saved.map((row) => (
                <button key={row.id} type="button" onClick={() => { const loaded = loadLayout(row.id); if (loaded) loadLayoutIntoUi(loaded) }}>{row.name}</button>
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
                loadLayoutIntoUi(importLayoutJson(await file.text()))
                setImportError('')
              } catch {
                setImportError('Could not import that file. Use a Highland layout JSON export.')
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
      {linkBanner && !linkError && (
        <div className="link-banner no-print" data-testid="link-banner">
          <p>Loaded layout from link: "{linkBanner}"</p>
          <div className="choice-row">
            {previousLayout && (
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
          <p>This will clear placed cabinets, fillers, appliances, and openings.</p>
          <div className="choice-row">
            <button type="button" onClick={() => { setPendingReset(null); setUndoLayout(null) }}>Keep current layout</button>
            <button type="button" className="primary" onClick={confirmPendingReset}>Replace room</button>
          </div>
        </div>
      )}
      {undoLayout && !pendingReset && (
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

      {step === 1 && (
        <section className="panel step-panel" data-testid="step-1">
          <h2>Room & Walls</h2>
          <p className="lead">Choose the room, set wall lengths, then continue to openings and cabinets.</p>
          <div className="choice-row">
            <button type="button" className={roomKind === 'kitchen' ? 'active' : ''} onClick={() => applyShape(layout.preset === 'bath-vanity' ? 'l-shape' : shapeOf(layout), 'kitchen')}>Kitchen</button>
            <button type="button" className={roomKind === 'bath' ? 'active' : ''} onClick={() => applyShape('single-wall', 'bath')}>Bath Vanity</button>
          </div>
          {roomKind === 'kitchen' && (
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
            <label className="field"><span>Project name</span><input value={layout.name} onChange={(e) => patch({ ...layout, name: e.target.value })} /></label>
            <label className="field">
              <span>Door style</span>
              <select value={layout.finish} onChange={(e) => patch({ ...layout, finish: e.target.value as Finish })}>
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
          </div>
          <div className="room-grid">
            {layout.walls.map((w) => (
              <div key={w.id} className="wall-edit">
                <label className="field"><span>Wall name</span><input value={w.name} onChange={(e) => patch(renameWall(layout, w.id, e.target.value))} /></label>
                <InchField label={`${w.name} length`} value={w.lengthIn} min={12} onChange={(v) => patch(setWallLength(layout, w.id, v))} />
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
                <button type="button" onClick={() => { if (islandSelected) { const gap = lowerGap?.widthIn ?? 0; if (gap >= 0.5) patch(placeIslandFiller(layout, Math.min(gap, 6))) } else if (wall) patch(fillRemainingGap(layout, wall.id, 'lower')) }}>Fill remaining gap · lower</button>
                {wall && <button type="button" onClick={() => patch(fillRemainingGap(layout, wall.id, 'upper'))}>Fill remaining gap · upper</button>}
              </div>
              {capNotice && <p className="cap-note">{capNotice}</p>}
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
                  title="Wall Elevation"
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
          </div>
          <div className="panel parts-panel" data-testid="parts-list">
            <div className="parts-head">
              <h2>Ready-to-Order Highland SKU + Filler List</h2>
              <div className="choice-row">
                <button type="button" onClick={() => navigator.clipboard.writeText(bomToTsv(orderBom))}>Copy for Material Order</button>
                <button type="button" onClick={() => downloadText(`${layout.name || 'highland'}-bom.csv`, bomToCsv(orderBom), 'text/csv')}>Download CSV</button>
                <button type="button" onClick={() => downloadText(`${layout.name || 'highland'}-layout.json`, exportLayoutJson(layout))}>Download Layout JSON</button>
              </div>
            </div>
            <p className="muted">{layout.name} · {DOOR_STYLES.find((s) => s.finish === layout.finish)?.code} · {layout.finish}</p>
            {layout.island?.enabled && (
              <p className="muted">Island {formatInches(layout.island.widthIn)} × {formatInches(layout.island.depthIn)} · {islandOrientationLabel(layout.island)}</p>
            )}
            <div className="table-wrap">
              <table>
                <thead><tr><th>SKU</th><th>Qty</th><th>Category</th><th>Description</th><th>W × H × D</th><th>Notes</th></tr></thead>
                <tbody>
                  {orderBom.map((row) => (
                    <tr key={`${row.sku}-${row.notes.join()}`}>
                      <td>{row.sku}</td><td>{row.qty}</td><td>{row.category}</td><td>{row.description}</td>
                      <td>{row.widthIn ?? '—'} × {row.heightIn ?? '—'} × {row.depthIn ?? '—'}</td>
                      <td>{row.notes.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {applianceRows.length > 0 && (
              <div className="appliance-list">
                <h3>Appliances (not Highland SKUs)</h3>
                <ul>{applianceRows.map((row) => <li key={row.sku}>{row.sku} × {row.qty} · {row.description}</li>)}</ul>
              </div>
            )}
            {fixtureRows.length > 0 && (
              <div className="appliance-list">
                <h3>Bath fixtures (not Highland SKUs)</h3>
                <ul>{fixtureRows.map((row) => <li key={row.sku}>{row.sku} × {row.qty} · {row.description}</li>)}</ul>
              </div>
            )}
          </div>
        </section>
      )}

      <footer className="wizard-nav no-print">
        <button type="button" disabled={step === 1} onClick={() => setStep((s) => (s > 1 ? ((s - 1) as Step) : s))}>Back</button>
        <button type="button" className="primary" disabled={step === 4} onClick={() => setStep((s) => (s < 4 ? ((s + 1) as Step) : s))}>Next</button>
      </footer>

      <section className="print-sheet">
        <h1>{layout.name}</h1>
        <p>{DOOR_STYLES.find((s) => s.finish === layout.finish)?.code} · {layout.finish} · Ceiling {formatInches(layout.room.ceilingHeightIn)} · Uppers {formatInches(layout.room.upperHeightIn)}</p>
        <div className="print-card">
        <h2>Top-Down · Base</h2>
        <PlanView layout={layout} selected={null} selectedWallId="" onSelectWall={() => undefined} onSelectItem={() => undefined} zoomable={false} layer="lower" />
        </div>
        <div className="print-card">
        <h2>Top-Down · Uppers</h2>
        <PlanView layout={layout} selected={null} selectedWallId="" onSelectWall={() => undefined} onSelectItem={() => undefined} zoomable={false} layer="upper" />
        </div>
        {layout.walls.map((w) => (
          <div key={w.id} className="print-card">
            <h2>{w.name} Elevation</h2>
            <ElevationView layout={layout} wall={w} selected={null} onSelectItem={() => undefined} zoomable={false} />
            <p>
              {w.items.map((item) => `${item.sku} @ ${formatInches(item.offsetIn)}`).join(' · ') || 'No cabinets'}
              {w.openings.length > 0 ? ` · ${w.openings.map((op) => `${op.kind} ${formatInches(op.widthIn)} @ ${formatInches(op.offsetIn)}`).join(' · ')}` : ''}
            </p>
          </div>
        ))}
        {layout.island?.enabled && (
          <p>Island {formatInches(layout.island.widthIn)} × {formatInches(layout.island.depthIn)} · {islandOrientationLabel(layout.island)}: {layout.island.items.map((item) => `${item.sku} @ ${formatInches(item.offsetIn)}`).join(' · ') || 'No cabinets'}</p>
        )}
        <div className="print-card">
        <h2>Parts & filler cut list</h2>
        <table>
          <thead><tr><th>SKU</th><th>Qty</th><th>Notes</th></tr></thead>
          <tbody>
            {orderBom.map((row) => (
              <tr key={`p-${row.sku}-${row.notes.join()}`}><td>{row.sku}</td><td>{row.qty}</td><td>{row.notes.join('; ') || row.description}</td></tr>
            ))}
          </tbody>
        </table>
        {applianceRows.length > 0 && <p>Appliances: {applianceRows.map((r) => `${r.sku} × ${r.qty}`).join(', ')}</p>}
        </div>
      </section>
    </div>
  )
}
