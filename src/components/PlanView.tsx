import type { PointerEvent, Ref } from 'react'
import { getSku } from '../lib/catalog'
import {
  computeWalkways,
  cornerFootprint,
  itemFootprint,
  itemOccupiesRun,
  planBounds,
  wallEndPoint,
  wallPoint,
} from '../lib/geometry'
import { formatInches } from '../lib/inches'
import { isSinkSku } from '../lib/geometry'
import { fitBoxLabel } from '../lib/labels'
import type { Layout, Selection, Wall } from '../lib/types'

interface Props {
  layout: Layout
  selected: Selection | null
  selectedWallId: string
  onSelectWall: (wallId: string) => void
  onSelectItem: (sel: Selection) => void
  outlineOnly?: boolean
  ghost?: { wallId: string; offsetIn: number; widthIn: number } | null
  badge?: string | null
  onItemPointerDown?: (sel: Selection, event: PointerEvent) => void
  onOpeningPointerDown?: (wallId: string, openingId: string, event: PointerEvent) => void
  svgRef?: Ref<SVGSVGElement>
}

function poly(points: { x: number; y: number }[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ')
}

function wallFill(wall: Wall, selectedWallId: string): string {
  return wall.id === selectedWallId ? '#1b3a4b' : '#3d5563'
}

export function PlanView({
  layout,
  selected,
  selectedWallId,
  onSelectWall,
  onSelectItem,
  outlineOnly = false,
  ghost = null,
  badge = null,
  onItemPointerDown,
  onOpeningPointerDown,
  svgRef,
}: Props) {
  const bounds = planBounds(layout)
  const walks = computeWalkways(layout)

  return (
    <svg
      ref={svgRef}
      className="plan-svg"
      viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
      role="img"
      aria-label="Top-down cabinet plan"
    >
      <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} fill="#f7f4ee" />
      {layout.walls.map((wall) => {
        const a = wallEndPoint(wall, 'start')
        const b = wallEndPoint(wall, 'end')
        const label = wallPoint(wall, wall.lengthIn / 2, -16)
        return (
          <g key={wall.id} onClick={() => onSelectWall(wall.id)} className="wall-hit">
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={wallFill(wall, selectedWallId)} strokeWidth={3.2} />
            <text
              x={label.x}
              y={label.y}
              textAnchor="middle"
              className="svg-label wall-name"
              fontSize={4.2}
              transform={Math.abs(wall.dirY) > 0.5 ? `rotate(-90 ${label.x} ${label.y})` : undefined}
            >
              {wall.name} {formatInches(wall.lengthIn)}
            </text>
            {wall.openings.map((op) => {
              const p1 = wallPoint(wall, op.offsetIn, 0)
              const p2 = wallPoint(wall, op.offsetIn + op.widthIn, 0)
              const isSel = selected?.itemId === op.id
              return (
                <g
                  key={op.id}
                  className="opening-hit"
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectWall(wall.id)
                    onSelectItem({ wallId: wall.id, itemId: op.id })
                  }}
                  onPointerDown={(e) => onOpeningPointerDown?.(wall.id, op.id, e)}
                >
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={10} />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={isSel ? '#c45c26' : op.kind === 'window' ? '#1d6f9f' : '#8a4b12'}
                    strokeWidth={isSel ? 6 : 5}
                  />
                </g>
              )
            })}
            {!outlineOnly && wall.items.filter((item) => itemOccupiesRun(item, 'upper') && !itemOccupiesRun(item, 'lower')).map((item) => {
              const sku = getSku(item.sku)
              const fp = sku?.isCorner ? cornerFootprint(wall, item, layout) : itemFootprint(wall, { ...item, depthIn: item.depthIn || 12 }, true)
              if (!fp) return null
              const isSel = selected?.itemId === item.id
              return (
                <polygon
                  key={`u-${item.id}`}
                  points={poly(fp.points)}
                  fill="none"
                  stroke={isSel ? '#c45c26' : '#5b7c8d'}
                  strokeWidth={isSel ? 1.3 : 0.7}
                  strokeDasharray="2.2 1.6"
                  style={{ pointerEvents: 'stroke' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectWall(wall.id)
                    onSelectItem({ wallId: wall.id, itemId: item.id })
                  }}
                />
              )
            })}
            {!outlineOnly && wall.items.filter((item) => itemOccupiesRun(item, 'lower')).map((item) => {
              const sku = getSku(item.sku)
              const fp = sku?.isCorner ? cornerFootprint(wall, item, layout) : itemFootprint(wall, item, false)
              if (!fp) return null
              const isSel = selected?.itemId === item.id
              const filler = Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(sku?.isFiller)
              const cx = fp.points.reduce((s, p) => s + p.x, 0) / fp.points.length
              const cy = fp.points.reduce((s, p) => s + p.y, 0) / fp.points.length
              const labelDepth = filler && item.widthIn <= 6 ? Math.max(item.depthIn || 24, 18) + 8 : null
              const labelPoint = labelDepth == null ? { x: cx, y: cy } : wallPoint(wall, item.offsetIn + item.widthIn / 2, labelDepth)
              const fitted = fitBoxLabel(filler ? item.label ?? `F ${item.widthIn}"` : item.sku, Math.max(item.widthIn, 6))
              return (
                <g
                  key={item.id}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectWall(wall.id)
                    onSelectItem({ wallId: wall.id, itemId: item.id })
                  }}
                  onPointerDown={(e) => onItemPointerDown?.({ wallId: wall.id, itemId: item.id }, e)}
                >
                  <polygon
                    points={poly(fp.points)}
                    fill={filler ? '#f3d2a2' : sku?.isAppliance ? '#d9e4ea' : '#efe4cc'}
                    stroke={isSel ? '#c45c26' : '#1b3a4b'}
                    strokeWidth={isSel ? 1.6 : 0.8}
                  />
                  <text
                    x={labelPoint.x}
                    y={labelPoint.y}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="svg-label"
                    fontSize={fitted.fontSize}
                  >
                    {fitted.text}
                  </text>
                  {isSinkSku(item) && (
                    <ellipse cx={cx} cy={cy + 2} rx={Math.min(8, item.widthIn / 4)} ry={5} fill="none" stroke="#1d6f9f" strokeWidth={0.7} />
                  )}
                </g>
              )
            })}
          </g>
        )
      })}
      {ghost && layout.walls.filter((wall) => wall.id === ghost.wallId).map((wall) => {
        const p1 = wallPoint(wall, ghost.offsetIn, 0)
        const p2 = wallPoint(wall, ghost.offsetIn + ghost.widthIn, 0)
        const p3 = wallPoint(wall, ghost.offsetIn + ghost.widthIn, 24)
        const p4 = wallPoint(wall, ghost.offsetIn, 24)
        return <polygon key="ghost" points={poly([p1, p2, p3, p4])} fill="rgba(196,92,38,0.25)" stroke="#c45c26" strokeDasharray="2 1.5" />
      })}
      {ghost && ghost.wallId === 'island' && layout.island?.enabled && (
        <rect
          x={layout.island.xIn + ghost.offsetIn}
          y={layout.island.yIn}
          width={ghost.widthIn}
          height={layout.island.depthIn}
          fill="rgba(196,92,38,0.25)"
          stroke="#c45c26"
          strokeDasharray="2 1.5"
        />
      )}
      {badge && (
        <text x={bounds.x + 8} y={bounds.y + 10} className="svg-label" fontSize={4.2}>{badge}</text>
      )}
      {layout.island?.enabled && (
        <g
          onClick={() => onSelectWall('island')}
          className="wall-hit"
        >
          <rect
            x={layout.island.xIn}
            y={layout.island.yIn}
            width={layout.island.widthIn}
            height={layout.island.depthIn}
            fill={selectedWallId === 'island' ? '#f3ead6' : '#efe4cc'}
            stroke={selectedWallId === 'island' ? '#c45c26' : '#1b3a4b'}
            strokeWidth={1}
          />
          {!outlineOnly && layout.island.items.map((item) => {
            const depth = Math.min(item.depthIn || 24, layout.island!.depthIn)
            const x = layout.island!.xIn + item.offsetIn
            const y = layout.island!.yIn + layout.island!.depthIn - depth
            const fitted = fitBoxLabel(item.label ?? item.sku, item.widthIn)
            const isSel = selected?.itemId === item.id
            return (
              <g
                key={item.id}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectWall('island')
                  onSelectItem({ wallId: 'island', itemId: item.id })
                }}
                onPointerDown={(e) => onItemPointerDown?.({ wallId: 'island', itemId: item.id }, e)}
              >
                <rect
                  x={x}
                  y={y}
                  width={item.widthIn}
                  height={depth}
                  fill={item.stockSku ? '#f3d2a2' : '#e7d7b4'}
                  stroke={isSel ? '#c45c26' : '#1b3a4b'}
                  strokeWidth={isSel ? 1.4 : 0.7}
                />
                <text x={x + item.widthIn / 2} y={y + depth / 2} textAnchor="middle" dominantBaseline="middle" className="svg-label" fontSize={fitted.fontSize}>
                  {fitted.text}
                </text>
              </g>
            )
          })}
          <text
            x={layout.island.xIn + layout.island.widthIn / 2}
            y={layout.island.yIn + 6}
            textAnchor="middle"
            className="svg-label"
            fontSize={4.2}
          >
            Island {formatInches(layout.island.widthIn)} × {formatInches(layout.island.depthIn)}
          </text>
        </g>
      )}
      {!outlineOnly && walks.map((walk) => (
        <g key={walk.id}>
          <line
            x1={walk.x1}
            y1={walk.y1}
            x2={walk.x2}
            y2={walk.y2}
            stroke={walk.status === 'ok' ? '#1f7a4d' : walk.status === 'tight' ? '#b42318' : '#b86e00'}
            strokeWidth={0.8}
            strokeDasharray="2 1.5"
          />
          <text
            x={(walk.x1 + walk.x2) / 2 + 6}
            y={(walk.y1 + walk.y2) / 2 - 3}
            textAnchor="middle"
            className={`svg-label ${walk.status === 'ok' ? '' : 'warn'}`}
            fontSize={4.2}
          >
            {formatInches(walk.clearanceIn)} aisle
          </text>
        </g>
      ))}
    </svg>
  )
}
