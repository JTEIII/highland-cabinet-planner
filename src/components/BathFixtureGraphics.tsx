import { isBathFixtureSku } from '../lib/catalog'
import { wallPoint } from '../lib/geometry'
import type { PlacedItem, Wall } from '../lib/types'

function poly(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x},${point.y}`).join(' ')
}

function alongPoint(wall: Wall, item: PlacedItem, alongIn: number, depthIn: number): { x: number; y: number } {
  return wallPoint(wall, item.offsetIn + alongIn, depthIn)
}

function footprintPoints(wall: Wall, item: PlacedItem, inset = 0): { x: number; y: number }[] {
  const depth = Math.max(inset + 1, (item.depthIn || 24) - inset)
  return [
    alongPoint(wall, item, inset, inset),
    alongPoint(wall, item, item.widthIn - inset, inset),
    alongPoint(wall, item, item.widthIn - inset, depth),
    alongPoint(wall, item, inset, depth),
  ]
}

export function BathFixturePlan({
  wall,
  item,
  selected,
}: {
  wall: Wall
  item: PlacedItem
  selected: boolean
}) {
  if (!isBathFixtureSku(item.sku)) return null
  const stroke = selected ? '#c45c26' : '#1b3a4b'
  const strokeWidth = selected ? 1.5 : 0.8
  const depth = item.depthIn || 24
  const mid = alongPoint(wall, item, item.widthIn / 2, depth / 2)
  const horizontal = Math.abs(wall.dirX) > 0.5

  if (item.sku === 'TOILET') {
    const tank = [
      alongPoint(wall, item, 1, 0.6),
      alongPoint(wall, item, item.widthIn - 1, 0.6),
      alongPoint(wall, item, item.widthIn - 1, 7.5),
      alongPoint(wall, item, 1, 7.5),
    ]
    const bowl = alongPoint(wall, item, item.widthIn / 2, 17)
    return (
      <g>
        <polygon points={poly(footprintPoints(wall, item))} fill="#f4f7f8" stroke={stroke} strokeWidth={strokeWidth} />
        <polygon points={poly(tank)} fill="#e4eef2" stroke={stroke} strokeWidth={0.7} />
        <ellipse
          cx={bowl.x}
          cy={bowl.y}
          rx={horizontal ? 6.2 : 8.4}
          ry={horizontal ? 8.4 : 6.2}
          fill="#f7fbfc"
          stroke={stroke}
          strokeWidth={0.7}
        />
      </g>
    )
  }

  if (item.sku === 'TUB60' || item.sku === 'TUB30') {
    const basin = alongPoint(wall, item, item.widthIn / 2, depth / 2)
    const drain = alongPoint(wall, item, item.widthIn / 2, depth * 0.62)
    const basinAlong = Math.max(4, item.widthIn / 2 - 4)
    const basinDepth = Math.max(4, depth / 2 - 4)
    return (
      <g>
        <polygon points={poly(footprintPoints(wall, item))} fill="#e7f1f4" stroke={stroke} strokeWidth={strokeWidth} />
        <ellipse
          cx={basin.x}
          cy={basin.y}
          rx={horizontal ? basinAlong : basinDepth}
          ry={horizontal ? basinDepth : basinAlong}
          fill="#f7fbfc"
          stroke="#5b7c8d"
          strokeWidth={0.7}
        />
        <circle cx={drain.x} cy={drain.y} r={1.5} fill="none" stroke="#1d6f9f" strokeWidth={0.7} />
      </g>
    )
  }

  const curb = footprintPoints(wall, item, 2.4)
  const drain = mid
  const corners = footprintPoints(wall, item, 4)
  return (
    <g>
      <polygon points={poly(footprintPoints(wall, item))} fill="#eef5f7" stroke={stroke} strokeWidth={strokeWidth} />
      <polygon points={poly(curb)} fill="none" stroke="#5b7c8d" strokeWidth={0.8} />
      <line x1={corners[0].x} y1={corners[0].y} x2={corners[2].x} y2={corners[2].y} stroke="#9bb4c0" strokeWidth={0.5} />
      <line x1={corners[1].x} y1={corners[1].y} x2={corners[3].x} y2={corners[3].y} stroke="#9bb4c0" strokeWidth={0.5} />
      <circle cx={drain.x} cy={drain.y} r={1.6} fill="none" stroke="#1d6f9f" strokeWidth={0.7} />
    </g>
  )
}

export function BathFixtureElevation({
  item,
  x,
  floorY,
  selected,
}: {
  item: PlacedItem
  x: number
  floorY: number
  selected: boolean
}) {
  if (!isBathFixtureSku(item.sku)) return null
  const stroke = selected ? '#c45c26' : '#1b3a4b'
  const strokeWidth = selected ? 1.2 : 0.7
  const w = item.widthIn

  if (item.sku === 'TOILET') {
    const tankW = Math.min(16, w - 2)
    const tankX = x + (w - tankW) / 2
    return (
      <g>
        <rect x={tankX} y={floorY - 30} width={tankW} height={12} fill="#e4eef2" stroke={stroke} strokeWidth={strokeWidth} />
        <ellipse cx={x + w / 2} cy={floorY - 16.5} rx={Math.min(7.5, w / 2 - 1)} ry={3.2} fill="#f7fbfc" stroke={stroke} strokeWidth={strokeWidth} />
        <path
          d={`M ${x + w / 2 - 4.5} ${floorY - 14} L ${x + w / 2 - 3.2} ${floorY} L ${x + w / 2 + 3.2} ${floorY} L ${x + w / 2 + 4.5} ${floorY - 14} Z`}
          fill="#eef4f6"
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      </g>
    )
  }

  if (item.sku === 'TUB60' || item.sku === 'TUB30') {
    return (
      <g>
        <rect x={x} y={floorY - 18} width={w} height={18} fill="#e7f1f4" stroke={stroke} strokeWidth={strokeWidth} />
        <line x1={x} y1={floorY - 18} x2={x + w} y2={floorY - 18} stroke={stroke} strokeWidth={1.3} />
        <line x1={x + 1.5} y1={floorY - 15.5} x2={x + w - 1.5} y2={floorY - 15.5} stroke="#5b7c8d" strokeWidth={0.6} />
      </g>
    )
  }

  return (
    <g>
      <rect x={x} y={floorY - 4} width={w} height={4} fill="#d5e2ea" stroke={stroke} strokeWidth={strokeWidth} />
      <rect x={x + 0.8} y={floorY - 80} width={Math.max(1, w - 1.6)} height={76} fill="rgba(215,235,245,0.35)" stroke={stroke} strokeWidth={strokeWidth} />
      <line x1={x + w / 2} y1={floorY - 80} x2={x + w / 2} y2={floorY - 4} stroke="#5b7c8d" strokeWidth={0.5} />
    </g>
  )
}
