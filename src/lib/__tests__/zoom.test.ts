import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ZOOM,
  clampScale,
  panBySvgDelta,
  zoomAroundPoint,
  zoomedViewBox,
  type ZoomBounds,
  type ZoomState,
} from '../zoom'

const base: ZoomBounds = { x: 10, y: 20, w: 100, h: 80 }

describe('zoomedViewBox', () => {
  it('returns the base bounds at 1x and halves or quarters them at 2x and 4x', () => {
    expect(zoomedViewBox(base, DEFAULT_ZOOM)).toEqual(base)
    expect(zoomedViewBox(base, { scale: 2, panX: 0, panY: 0 })).toEqual({ x: 10, y: 20, w: 50, h: 40 })
    expect(zoomedViewBox(base, { scale: 4, panX: 12, panY: 8 })).toEqual({ x: 22, y: 28, w: 25, h: 20 })
  })

  it('clamps scale to 1..4', () => {
    expect(clampScale(0.2)).toBe(1)
    expect(clampScale(9)).toBe(4)
    expect(clampScale(Number.NaN)).toBe(1)
    expect(zoomedViewBox(base, { scale: 8, panX: 0, panY: 0 }).w).toBe(25)
    expect(zoomedViewBox(base, { scale: 0.25, panX: 0, panY: 0 })).toEqual(base)
  })
})

describe('zoomAroundPoint', () => {
  it('keeps the focal SVG point fixed when the view can stay inside the bounds', () => {
    const focal = { x: 40, y: 36 }
    const next = zoomAroundPoint(base, DEFAULT_ZOOM, 2, focal.x, focal.y)
    const box = zoomedViewBox(base, next)
    expect(next.scale).toBe(2)
    expect(focal.x).toBeGreaterThanOrEqual(box.x)
    expect(focal.x).toBeLessThanOrEqual(box.x + box.w)
    expect(focal.y).toBeGreaterThanOrEqual(box.y)
    expect(focal.y).toBeLessThanOrEqual(box.y + box.h)
    const fx = (focal.x - base.x) / base.w
    const fy = (focal.y - base.y) / base.h
    expect(box.x + fx * box.w).toBeCloseTo(focal.x)
    expect(box.y + fy * box.h).toBeCloseTo(focal.y)
  })

  it('clamps the next scale to 1..4', () => {
    expect(zoomAroundPoint(base, DEFAULT_ZOOM, 12, 60, 60).scale).toBe(4)
    expect(zoomAroundPoint(base, { scale: 2, panX: 20, panY: 10 }, 0.1, 60, 60).scale).toBe(1)
  })
})

describe('panBySvgDelta', () => {
  it('clamps pan so the zoomed drawing never leaves the base bounds', () => {
    const zoomed: ZoomState = { scale: 2, panX: 10, panY: 8 }
    const far = panBySvgDelta(base, zoomed, 1000, 1000)
    const box = zoomedViewBox(base, far)
    expect(far.panX).toBe(50)
    expect(far.panY).toBe(40)
    expect(box.x).toBe(base.x + 50)
    expect(box.y).toBe(base.y + 40)
    expect(box.x + box.w).toBe(base.x + base.w)
    expect(box.y + box.h).toBe(base.y + base.h)

    const back = panBySvgDelta(base, far, -1000, -1000)
    expect(back.panX).toBe(0)
    expect(back.panY).toBe(0)
    expect(zoomedViewBox(base, back).x).toBe(base.x)
    expect(zoomedViewBox(base, back).y).toBe(base.y)
  })

  it('cannot pan at 1x', () => {
    expect(panBySvgDelta(base, DEFAULT_ZOOM, 30, 20)).toEqual(DEFAULT_ZOOM)
  })
})
