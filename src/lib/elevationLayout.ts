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

/** Convert an elevation SVG x into a wall offset, centering the dragged width under the pointer. */
export function elevationOffsetFromSvgX(svgX: number, widthIn: number): number {
  return svgX - ELEVATION_PAD_X - widthIn / 2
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
): number {
  return elevationOffsetFromSvgX(elevationSvgXFromClient(clientX, svgLeft, svgWidth, viewBox), widthIn)
}

export function dimensionTicks(lengthIn: number): number[] {
  const step = lengthIn > 144 ? 24 : 12
  const ticks = [0]
  for (let mark = step; mark < lengthIn - 0.01; mark += step) ticks.push(mark)
  if (ticks[ticks.length - 1] !== lengthIn) ticks.push(lengthIn)
  return ticks
}

export function elevationTickAnchor(tick: number, lengthIn: number): 'start' | 'middle' | 'end' {
  if (tick <= 0) return 'start'
  if (tick >= lengthIn - 0.01) return 'end'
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
): { left: number; right: number } {
  const x = ELEVATION_PAD_X + tick
  const width = elevationTickLabelWidth(label)
  const anchor = elevationTickAnchor(tick, lengthIn)
  if (anchor === 'start') return { left: x, right: x + width }
  if (anchor === 'end') return { left: x - width, right: x }
  return { left: x - width / 2, right: x + width / 2 }
}
