import type { Wall } from './types'
import type { ZoomBounds } from './zoom'

/** Horizontal padding that keeps end dimension labels inside the elevation viewBox. */
export const ELEVATION_PAD_X = 18
export const ELEVATION_PAD_Y = 12
export const ELEVATION_DIM_BAND = 22

export function elevationViewSize(lengthIn: number, ceilingHeightIn: number): { width: number; height: number } {
  return {
    width: lengthIn + ELEVATION_PAD_X * 2,
    height: ceilingHeightIn + ELEVATION_PAD_Y * 2 + ELEVATION_DIM_BAND,
  }
}

/**
 * True when standing inside the room and facing the wall, offsetIn runs right-to-left.
 * West and south walls do this; north and east do not. Stored offsetIn is unchanged.
 */
export function elevationMirrored(
  wall: Pick<Wall, 'dirX' | 'dirY' | 'inwardX' | 'inwardY'> & Partial<Pick<Wall, 'role' | 'id'>>,
): boolean {
  if (wall.id === 'island') return false
  const viewX = -wall.inwardX
  const viewY = -wall.inwardY
  const leftX = viewY
  const leftY = -viewX
  return wall.dirX * leftX + wall.dirY * leftY > 0.5
}

/** Left edge of an item on the elevation, in wall inches from the drawing's left. */
export function elevationVisualX(
  wall: Pick<Wall, 'lengthIn' | 'dirX' | 'dirY' | 'inwardX' | 'inwardY'> & Partial<Pick<Wall, 'role' | 'id'>>,
  offsetIn: number,
  widthIn: number,
): number {
  return elevationMirrored(wall) ? wall.lengthIn - (offsetIn + widthIn) : offsetIn
}

/** Convert an elevation SVG x into a wall offset, centering the dragged width under the pointer. */
export function elevationOffsetFromSvgX(
  svgX: number,
  widthIn: number,
  wall?: Pick<Wall, 'lengthIn' | 'dirX' | 'dirY' | 'inwardX' | 'inwardY'> & Partial<Pick<Wall, 'role' | 'id'>>,
): number {
  const fromLeft = svgX - ELEVATION_PAD_X - widthIn / 2
  if (!wall || !elevationMirrored(wall)) return fromLeft
  return wall.lengthIn - widthIn - fromLeft
}

/** Map a client x through the current elevation viewBox, including a zoomed viewBox. */
export function elevationSvgXFromClient(
  clientX: number,
  svgLeft: number,
  svgWidth: number,
  viewBox: Pick<ZoomBounds, 'x' | 'w'>,
): number {
  if (svgWidth <= 0 || viewBox.w <= 0) return viewBox.x
  return viewBox.x + ((clientX - svgLeft) / svgWidth) * viewBox.w
}

export function elevationOffsetFromClient(
  clientX: number,
  svgLeft: number,
  svgWidth: number,
  viewBox: Pick<ZoomBounds, 'x' | 'w'>,
  widthIn: number,
  wall?: Pick<Wall, 'lengthIn' | 'dirX' | 'dirY' | 'inwardX' | 'inwardY'> & Partial<Pick<Wall, 'role' | 'id'>>,
): number {
  return elevationOffsetFromSvgX(elevationSvgXFromClient(clientX, svgLeft, svgWidth, viewBox), widthIn, wall)
}

/** Screen x of a stored offset tick. Mirrored walls put offset 0 on the right. */
export function elevationTickVisualX(
  tick: number,
  lengthIn: number,
  mirrored: boolean,
): number {
  return ELEVATION_PAD_X + (mirrored ? lengthIn - tick : tick)
}

export function dimensionTicks(lengthIn: number): number[] {
  const step = lengthIn > 144 ? 24 : 12
  const ticks = [0]
  for (let mark = step; mark < lengthIn - 0.01; mark += step) ticks.push(mark)
  if (ticks[ticks.length - 1] !== lengthIn) ticks.push(lengthIn)
  return ticks
}

export function elevationTickAnchor(tick: number, lengthIn: number, mirrored = false): 'start' | 'middle' | 'end' {
  const visualLeft = mirrored ? tick >= lengthIn - 0.01 : tick <= 0
  const visualRight = mirrored ? tick <= 0 : tick >= lengthIn - 0.01
  if (visualLeft) return 'start'
  if (visualRight) return 'end'
  return 'middle'
}

/** Keep the end label clear of the previous 24" mark on walls such as 150". */
export function elevationTickShowsLabel(tick: number, lengthIn: number): boolean {
  if (tick <= 0 || tick >= lengthIn - 0.01) return true
  if (tick % 24 !== 0) return false
  return lengthIn - tick >= 14
}

/** Conservative SVG user-unit width for a dimension label such as 255.5". */
export function elevationTickLabelWidth(label: string): number {
  return label.length * 2.1
}

export function elevationTickLabelBox(
  tick: number,
  lengthIn: number,
  label: string,
  mirrored = false,
): { left: number; right: number } {
  const x = elevationTickVisualX(tick, lengthIn, mirrored)
  const width = elevationTickLabelWidth(label)
  const anchor = elevationTickAnchor(tick, lengthIn, mirrored)
  if (anchor === 'start') return { left: x, right: x + width }
  if (anchor === 'end') return { left: x - width, right: x }
  return { left: x - width / 2, right: x + width / 2 }
}
