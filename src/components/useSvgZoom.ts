import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  DEFAULT_ZOOM,
  panBySvgDelta,
  zoomAroundPoint,
  zoomedViewBox,
  type ZoomBounds,
  type ZoomState,
} from '../lib/zoom'

interface PointerSample {
  x: number
  y: number
}

function isItemTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('.zoom-item, .elev-item, .opening-hit'))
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

function screenDeltaToSvg(svg: SVGSVGElement, dx: number, dy: number): { x: number; y: number } {
  const ctm = svg.getScreenCTM()
  if (!ctm) return { x: 0, y: 0 }
  const det = ctm.a * ctm.d - ctm.b * ctm.c
  if (!det) return { x: 0, y: 0 }
  return {
    x: (ctm.d * dx - ctm.c * dy) / det,
    y: (-ctm.b * dx + ctm.a * dy) / det,
  }
}

function midpoint(a: PointerSample, b: PointerSample): PointerSample {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function distance(a: PointerSample, b: PointerSample): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function useSvgZoom(
  bounds: ZoomBounds,
  svg: SVGSVGElement | null,
  enabled: boolean,
  onCancelDrag?: () => void,
) {
  const [zoom, setZoom] = useState<ZoomState>(DEFAULT_ZOOM)
  const zoomRef = useRef(zoom)
  const boundsRef = useRef(bounds)
  const pointersRef = useRef(new Map<number, PointerSample>())
  const pinchRef = useRef<{ dist: number; mid: PointerSample } | null>(null)
  const panRef = useRef<{ id: number; x: number; y: number } | null>(null)
  const cancelRef = useRef(onCancelDrag)
  const blockItemDragRef = useRef(false)
  const [gestureLock, setGestureLock] = useState(false)

  useEffect(() => {
    zoomRef.current = zoom
    boundsRef.current = bounds
    cancelRef.current = onCancelDrag
  })

  const viewBox = zoomedViewBox(bounds, zoom)

  const commitZoom = (next: ZoomState) => {
    zoomRef.current = next
    setZoom(next)
  }

  const zoomBy = (factor: number, focal?: { x: number; y: number }) => {
    const current = zoomRef.current
    const box = zoomedViewBox(boundsRef.current, current)
    const x = focal?.x ?? box.x + box.w / 2
    const y = focal?.y ?? box.y + box.h / 2
    commitZoom(zoomAroundPoint(boundsRef.current, current, current.scale * factor, x, y))
  }

  const resetZoom = () => setZoom(DEFAULT_ZOOM)

  const onPointerDownCapture = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!enabled) return
    const svg = event.currentTarget
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    blockItemDragRef.current = pointersRef.current.size >= 2
    if (pointersRef.current.size >= 2) {
      setGestureLock(true)
      cancelRef.current?.()
      panRef.current = null
      const pts = [...pointersRef.current.values()]
      pinchRef.current = { dist: Math.max(1, distance(pts[0], pts[1])), mid: midpoint(pts[0], pts[1]) }
      svg.setPointerCapture(event.pointerId)
      return
    }
    if (isItemTarget(event.target)) setGestureLock(true)
    if (zoomRef.current.scale > 1 && !isItemTarget(event.target)) {
      setGestureLock(true)
      panRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      svg.setPointerCapture(event.pointerId)
    }
  }

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!enabled) return
    if (!pointersRef.current.has(event.pointerId)) return
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const svg = event.currentTarget

    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const pts = [...pointersRef.current.values()]
      const dist = distance(pts[0], pts[1])
      const mid = midpoint(pts[0], pts[1])
      const prev = pinchRef.current
      if (prev.dist > 0 && dist > 0) {
        const ratio = dist / prev.dist
        const focal = svgPoint(svg, prev.mid.x, prev.mid.y)
        if (focal) {
          const zoomed = zoomAroundPoint(boundsRef.current, zoomRef.current, zoomRef.current.scale * ratio, focal.x, focal.y)
          const screenDx = mid.x - prev.mid.x
          const screenDy = mid.y - prev.mid.y
          const svgDelta = screenDeltaToSvg(svg, screenDx, screenDy)
          const next = panBySvgDelta(boundsRef.current, zoomed, -svgDelta.x / ratio, -svgDelta.y / ratio)
          commitZoom(next)
        }
      }
      pinchRef.current = { dist, mid }
      return
    }

    const pan = panRef.current
    if (!pan || pan.id !== event.pointerId || zoomRef.current.scale <= 1) return
    const dx = event.clientX - pan.x
    const dy = event.clientY - pan.y
    const svgDelta = screenDeltaToSvg(svg, dx, dy)
    const next = panBySvgDelta(boundsRef.current, zoomRef.current, -svgDelta.x, -svgDelta.y)
    commitZoom(next)
    panRef.current = { id: pan.id, x: event.clientX, y: event.clientY }
  }

  const endPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(event.pointerId)
    blockItemDragRef.current = pointersRef.current.size >= 2
    if (pointersRef.current.size < 2) pinchRef.current = null
    if (panRef.current?.id === event.pointerId) panRef.current = null
    if (pointersRef.current.size === 1 && zoomRef.current.scale > 1) {
      const [id, point] = [...pointersRef.current.entries()][0]
      panRef.current = { id, x: point.x, y: point.y }
    }
    if (pointersRef.current.size === 0) setGestureLock(false)
  }

  useEffect(() => {
    if (!svg || !enabled) return
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey || zoomRef.current.scale > 1)) return
      event.preventDefault()
      const focal = svgPoint(svg, event.clientX, event.clientY)
      if (!focal) return
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15
      commitZoom(zoomAroundPoint(boundsRef.current, zoomRef.current, zoomRef.current.scale * factor, focal.x, focal.y))
    }
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length >= 2) event.preventDefault()
    }
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length >= 2 || zoomRef.current.scale > 1 || gestureLock) event.preventDefault()
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    svg.addEventListener('touchstart', onTouchStart, { passive: false })
    svg.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      svg.removeEventListener('wheel', onWheel)
      svg.removeEventListener('touchstart', onTouchStart)
      svg.removeEventListener('touchmove', onTouchMove)
    }
  }, [enabled, svg, gestureLock])

  return {
    zoom,
    viewBox,
    gestureLock,
    blockItemDragRef,
    zoomIn: (focal?: { x: number; y: number }) => zoomBy(2, focal),
    zoomOut: (focal?: { x: number; y: number }) => zoomBy(0.5, focal),
    resetZoom,
    svgHandlers: enabled
      ? {
          onPointerDownCapture,
          onPointerMove,
          onPointerUp: endPointer,
          onPointerCancel: endPointer,
          onLostPointerCapture: endPointer,
        }
      : {},
  }
}
