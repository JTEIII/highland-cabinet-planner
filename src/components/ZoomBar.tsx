import { zoomPercent, type ZoomState } from '../lib/zoom'

interface Props {
  zoom: ZoomState
  onZoomOut: () => void
  onZoomIn: () => void
  onReset: () => void
}

export function ZoomBar({ zoom, onZoomOut, onZoomIn, onReset }: Props) {
  const label = zoomPercent(zoom)
  return (
    <div className="zoom-bar" role="group" aria-label="Drawing zoom">
      <button type="button" aria-label="Zoom out" onClick={onZoomOut} disabled={zoom.scale <= 1}>
        −
      </button>
      <button type="button" aria-label="Reset zoom" onClick={onReset}>
        {label}
      </button>
      <button type="button" aria-label="Zoom in" onClick={onZoomIn} disabled={zoom.scale >= 4}>
        +
      </button>
    </div>
  )
}
