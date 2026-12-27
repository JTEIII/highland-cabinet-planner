import { cabinetFaceLayout, cabinetFacePalette, type CabinetFacePalette, type FacePanel } from '../lib/cabinetFaces'

function insetAmount(panel: FacePanel): number {
  return Math.min(1.15, Math.max(0.35, Math.min(panel.w, panel.h) * 0.12))
}

function pullSegment(panel: FacePanel): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!panel.pull) return null
  if (panel.kind === 'false-front' || panel.kind === 'cutout' || panel.kind === 'open-shelf' || panel.kind === 'blind' || panel.kind === 'wine-grid') {
    return null
  }
  const inset = insetAmount(panel)
  if (panel.pull.orientation === 'horizontal') {
    const len = Math.min(4.2, Math.max(1.4, panel.w * 0.34))
    const cx = panel.x + panel.w / 2
    const cy = panel.pull.side === 'top'
      ? panel.y + Math.min(1.5, panel.h * 0.18)
      : panel.y + Math.min(panel.h * 0.32, Math.max(1.1, panel.h / 2 - 0.4))
    return { x1: cx - len / 2, y1: cy, x2: cx + len / 2, y2: cy }
  }
  const len = Math.min(3.4, Math.max(1.2, panel.h * 0.16))
  const cy = panel.y + panel.h / 2
  const edge = panel.pull.side === 'left' ? panel.x + inset + 0.35 : panel.x + panel.w - inset - 0.35
  return { x1: edge, y1: cy - len / 2, x2: edge, y2: cy + len / 2 }
}

function PanelFace({
  panel,
  originX,
  originY,
  palette,
}: {
  panel: FacePanel
  originX: number
  originY: number
  palette: CabinetFacePalette
}) {
  const x = originX + panel.x
  const y = originY + panel.y
  const inset = insetAmount(panel)
  const pull = pullSegment(panel)

  if (panel.kind === 'open-shelf') {
    const shelves = panel.h >= 28 ? 3 : 2
    return (
      <g className="cabinet-face cabinet-face-shelf">
        <rect x={x} y={y} width={panel.w} height={panel.h} fill={palette.fill} stroke={palette.stroke} strokeWidth={0.35} />
        {Array.from({ length: shelves }, (_, index) => {
          const sy = y + ((index + 1) * panel.h) / (shelves + 1)
          return <line key={sy} x1={x + 0.4} y1={sy} x2={x + panel.w - 0.4} y2={sy} stroke={palette.shelf} strokeWidth={0.4} />
        })}
      </g>
    )
  }

  if (panel.kind === 'wine-grid') {
    const cols = panel.w >= 34 ? 6 : 5
    const rows = 3
    return (
      <g className="cabinet-face cabinet-face-wine">
        <rect x={x} y={y} width={panel.w} height={panel.h} fill={palette.fill} stroke={palette.stroke} strokeWidth={0.35} />
        {Array.from({ length: cols - 1 }, (_, index) => {
          const lx = x + ((index + 1) * panel.w) / cols
          return <line key={`c-${lx}`} x1={lx} y1={y + 0.3} x2={lx} y2={y + panel.h - 0.3} stroke={palette.inset} strokeWidth={0.3} />
        })}
        {Array.from({ length: rows - 1 }, (_, index) => {
          const ly = y + ((index + 1) * panel.h) / rows
          return <line key={`r-${ly}`} x1={x + 0.3} y1={ly} x2={x + panel.w - 0.3} y2={ly} stroke={palette.inset} strokeWidth={0.3} />
        })}
      </g>
    )
  }

  if (panel.kind === 'cutout') {
    return (
      <g className="cabinet-face cabinet-face-cutout">
        <rect x={x} y={y} width={panel.w} height={panel.h} fill={palette.cutout} stroke={palette.stroke} strokeWidth={0.4} />
        <rect
          x={x + inset}
          y={y + inset}
          width={Math.max(0.3, panel.w - inset * 2)}
          height={Math.max(0.3, panel.h - inset * 2)}
          fill="none"
          stroke={palette.inset}
          strokeWidth={0.3}
        />
      </g>
    )
  }

  return (
    <g className={`cabinet-face cabinet-face-${panel.kind}`}>
      <rect x={x} y={y} width={panel.w} height={panel.h} fill={palette.fill} stroke={palette.stroke} strokeWidth={0.38} />
      {panel.kind !== 'blind' && (
        <rect
          x={x + inset}
          y={y + inset}
          width={Math.max(0.3, panel.w - inset * 2)}
          height={Math.max(0.3, panel.h - inset * 2)}
          fill="none"
          stroke={palette.inset}
          strokeWidth={0.28}
        />
      )}
      {panel.kind === 'blind' && (
        <line x1={x + 0.5} y1={y + panel.h - 0.5} x2={x + panel.w - 0.5} y2={y + 0.5} stroke={palette.inset} strokeWidth={0.28} />
      )}
      {panel.cue === 'diagonal' && (
        <line x1={x + inset} y1={y + panel.h - inset} x2={x + panel.w - inset} y2={y + inset} stroke={palette.inset} strokeWidth={0.28} />
      )}
      {panel.cue === 'bifold' && (
        <polyline
          points={`${x + inset},${y + panel.h / 2} ${x + panel.w / 2},${y + inset} ${x + panel.w - inset},${y + panel.h / 2}`}
          fill="none"
          stroke={palette.inset}
          strokeWidth={0.28}
        />
      )}
      {panel.cue === 'angled' && (
        <line x1={x + panel.w * 0.18} y1={y + inset} x2={x + panel.w * 0.82} y2={y + inset} stroke={palette.inset} strokeWidth={0.28} />
      )}
      {pull && (
        <line
          className="cabinet-face-pull"
          x1={originX + pull.x1}
          y1={originY + pull.y1}
          x2={originX + pull.x2}
          y2={originY + pull.y2}
          stroke={palette.pull}
          strokeWidth={0.7}
          strokeLinecap="round"
        />
      )}
    </g>
  )
}

export function CabinetFaceElevation({
  sku,
  x,
  y,
  width,
  height,
  crewBw = false,
}: {
  sku: string
  x: number
  y: number
  width: number
  height: number
  crewBw?: boolean
}) {
  const layout = cabinetFaceLayout(sku, width, height)
  if (!layout) return null
  const palette = cabinetFacePalette(crewBw)
  return (
    <g className="cabinet-faces" data-sku={layout.sku} pointerEvents="none">
      {layout.panels.map((panel, index) => (
        <PanelFace key={`${layout.sku}-${panel.kind}-${index}`} panel={panel} originX={x} originY={y} palette={palette} />
      ))}
    </g>
  )
}
