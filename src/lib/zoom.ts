export interface ZoomBounds {
  x: number
  y: number
  w: number
  h: number
}

export interface ZoomState {
  scale: number
  panX: number
  panY: number
}

export const MIN_ZOOM = 1
export const MAX_ZOOM = 4
export const DEFAULT_ZOOM: ZoomState = { scale: 1, panX: 0, panY: 0 }

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_ZOOM
  return clamp(scale, MIN_ZOOM, MAX_ZOOM)
}

export function clampZoomState(baseBounds: ZoomBounds, state: ZoomState): ZoomState {
  const scale = clampScale(state.scale)
  const vw = baseBounds.w / scale
  const vh = baseBounds.h / scale
  const maxPanX = Math.max(0, baseBounds.w - vw)
  const maxPanY = Math.max(0, baseBounds.h - vh)
  return {
    scale,
    panX: clamp(Number.isFinite(state.panX) ? state.panX : 0, 0, maxPanX),
    panY: clamp(Number.isFinite(state.panY) ? state.panY : 0, 0, maxPanY),
  }
}

export function zoomedViewBox(baseBounds: ZoomBounds, state: ZoomState): ZoomBounds {
  const next = clampZoomState(baseBounds, state)
  return {
    x: baseBounds.x + next.panX,
    y: baseBounds.y + next.panY,
    w: baseBounds.w / next.scale,
    h: baseBounds.h / next.scale,
  }
}

export function formatViewBox(box: ZoomBounds): string {
  return `${box.x} ${box.y} ${box.w} ${box.h}`
}

/** Zoom so the SVG point under the focal stays put, then clamp the view inside the base bounds. */
export function zoomAroundPoint(
  baseBounds: ZoomBounds,
  state: ZoomState,
  nextScale: number,
  focalSvgX: number,
  focalSvgY: number,
): ZoomState {
  const current = zoomedViewBox(baseBounds, state)
  const scale = clampScale(nextScale)
  const fx = current.w === 0 ? 0.5 : (focalSvgX - current.x) / current.w
  const fy = current.h === 0 ? 0.5 : (focalSvgY - current.y) / current.h
  const vw = baseBounds.w / scale
  const vh = baseBounds.h / scale
  return clampZoomState(baseBounds, {
    scale,
    panX: focalSvgX - fx * vw - baseBounds.x,
    panY: focalSvgY - fy * vh - baseBounds.y,
  })
}

/** Shift the zoomed view origin by SVG deltas, then clamp so the drawing stays on screen. */
export function panBySvgDelta(baseBounds: ZoomBounds, state: ZoomState, dx: number, dy: number): ZoomState {
  const current = clampZoomState(baseBounds, state)
  return clampZoomState(baseBounds, {
    scale: current.scale,
    panX: current.panX + dx,
    panY: current.panY + dy,
  })
}

export function zoomPercent(state: ZoomState): string {
  return `${Math.round(clampScale(state.scale) * 100)}%`
}
