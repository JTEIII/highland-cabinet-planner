import {
  FILLER_CALLOUT_FILL,
  FILLER_CALLOUT_FONT,
  FILLER_CALLOUT_TEXT,
  FILLER_FILL,
  FILLER_HATCH,
  FILLER_HATCH_OPACITY,
  FILLER_STROKE,
  fillerCalloutSize,
} from '../lib/fillerStyle'

export function FillerHatchPattern({ id, crewBw = false }: { id: string; crewBw?: boolean }) {
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={3.2} height={3.2} patternTransform="rotate(45)">
      <rect width={3.2} height={3.2} fill={crewBw ? '#ffffff' : FILLER_FILL} />
      <line x1={0} y1={0} x2={0} y2={3.2} stroke={crewBw ? '#000000' : FILLER_HATCH} strokeWidth={crewBw ? 1.15 : 1.05} strokeOpacity={crewBw ? 1 : FILLER_HATCH_OPACITY} />
    </pattern>
  )
}

export function FillerCallout({
  x,
  y,
  leaderX,
  leaderY,
  label,
}: {
  x: number
  y: number
  leaderX: number
  leaderY: number
  label: string
}) {
  const size = fillerCalloutSize(label)
  const dx = leaderX - x
  const dy = leaderY - y
  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : size.w / 2 / Math.abs(dx)
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : size.h / 2 / Math.abs(dy)
  const edge = Math.min(scaleX, scaleY)
  const startX = Number.isFinite(edge) ? x + dx * edge : x
  const startY = Number.isFinite(edge) ? y + dy * edge : y
  return (
    <g className="filler-callout" pointerEvents="none">
      <line x1={startX} y1={startY} x2={leaderX} y2={leaderY} stroke={FILLER_STROKE} strokeWidth={0.7} />
      <rect
        x={x - size.w / 2}
        y={y - size.h / 2}
        width={size.w}
        height={size.h}
        rx={1.7}
        fill={FILLER_CALLOUT_FILL}
        stroke={FILLER_STROKE}
        strokeWidth={0.65}
      />
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={FILLER_CALLOUT_FONT}
        fontWeight={700}
        fill={FILLER_CALLOUT_TEXT}
      >
        {label}
      </text>
    </g>
  )
}
