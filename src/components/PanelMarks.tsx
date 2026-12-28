import type { BackPanelMark, EndPanelMark } from '../lib/panelMarks'

function markStroke(crewBw: boolean): string {
  return crewBw ? '#000000' : '#8a3b12'
}

function HaloLabel({
  x,
  y,
  text,
  crewBw,
}: {
  x: number
  y: number
  text: string
  crewBw: boolean
}) {
  const w = Math.max(12, text.length * 3.1 + 2.4)
  const h = 5.4
  return (
    <g className="panel-mark-label" pointerEvents="none">
      <rect
        className="panel-mark-halo"
        x={x - w / 2}
        y={y - h / 2}
        width={w}
        height={h}
        rx={1}
        fill="#ffffff"
        stroke={crewBw ? '#000000' : '#8a3b12'}
        strokeWidth={0.35}
      />
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="middle"
        className="svg-label"
        fontSize={3.4}
        fontWeight={700}
        fill={crewBw ? '#000000' : '#8a3b12'}
      >
        {text}
      </text>
    </g>
  )
}

function outwardOffset(mark: { x1: number; y1: number; x2: number; y2: number; labelX: number; labelY: number }, distance: number) {
  const midX = (mark.x1 + mark.x2) / 2
  const midY = (mark.y1 + mark.y2) / 2
  const dx = mark.labelX - midX
  const dy = mark.labelY - midY
  const length = Math.hypot(dx, dy) || 1
  return { nx: (dx / length) * distance, ny: (dy / length) * distance }
}

export function PlanEndPanelMark({ mark, crewBw = false }: { mark: EndPanelMark; crewBw?: boolean }) {
  const stroke = markStroke(crewBw)
  const { nx, ny } = outwardOffset(mark, 0.7)
  return (
    <g className="dep-mark" data-dep={mark.side} pointerEvents="none">
      <line x1={mark.x1} y1={mark.y1} x2={mark.x2} y2={mark.y2} stroke={stroke} strokeWidth={2.4} strokeLinecap="butt" />
      <line
        x1={mark.x1 + nx}
        y1={mark.y1 + ny}
        x2={mark.x2 + nx}
        y2={mark.y2 + ny}
        stroke={stroke}
        strokeWidth={0.7}
      />
      <HaloLabel x={mark.labelX} y={mark.labelY} text="DEP" crewBw={crewBw} />
    </g>
  )
}

export function PlanBackPanelMark({ mark, crewBw = false }: { mark: BackPanelMark; crewBw?: boolean }) {
  const stroke = markStroke(crewBw)
  const { nx, ny } = outwardOffset(mark, 0.85)
  return (
    <g className="back-pnl" pointerEvents="none">
      <line x1={mark.x1} y1={mark.y1} x2={mark.x2} y2={mark.y2} stroke={stroke} strokeWidth={2.8} strokeLinecap="butt" />
      <line
        x1={mark.x1 + nx}
        y1={mark.y1 + ny}
        x2={mark.x2 + nx}
        y2={mark.y2 + ny}
        stroke={stroke}
        strokeWidth={0.8}
      />
      <HaloLabel x={mark.labelX} y={mark.labelY} text="BACK PNL" crewBw={crewBw} />
    </g>
  )
}

export function ElevationEndPanelMark({
  x,
  y,
  h,
  side,
  tag,
  crewBw = false,
}: {
  x: number
  y: number
  h: number
  side: 'left' | 'right'
  tag: { x: number; y: number; w: number; h: number }
  crewBw?: boolean
}) {
  const stroke = markStroke(crewBw)
  const inset = side === 'left' ? 0.7 : -0.7
  return (
    <g className="dep-mark" data-dep={side} pointerEvents="none">
      <line x1={x} y1={y} x2={x} y2={y + h} stroke={stroke} strokeWidth={2.2} />
      <line x1={x + inset} y1={y + 0.4} x2={x + inset} y2={y + h - 0.4} stroke={stroke} strokeWidth={0.65} />
      <g className="panel-mark-label">
        <rect
          className="panel-mark-halo"
          x={tag.x}
          y={tag.y}
          width={tag.w}
          height={tag.h}
          rx={1}
          fill="#ffffff"
          stroke={stroke}
          strokeWidth={0.35}
        />
        <text
          x={tag.x + tag.w / 2}
          y={tag.y + tag.h / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          className="svg-label"
          fontSize={3.3}
          fontWeight={700}
          fill={crewBw ? '#000000' : '#8a3b12'}
        >
          DEP
        </text>
      </g>
    </g>
  )
}

export function ElevationBackPanelBadge({
  x,
  y,
  crewBw = false,
}: {
  x: number
  y: number
  crewBw?: boolean
}) {
  const stroke = markStroke(crewBw)
  return (
    <g className="back-pnl" pointerEvents="none">
      <rect x={x} y={y} width={28} height={6.2} rx={1.1} fill="#ffffff" stroke={stroke} strokeWidth={0.45} />
      <text
        x={x + 14}
        y={y + 3.2}
        textAnchor="middle"
        dominantBaseline="middle"
        className="svg-label"
        fontSize={3.4}
        fontWeight={700}
        fill={crewBw ? '#000000' : '#8a3b12'}
      >
        BACK PNL
      </text>
    </g>
  )
}
