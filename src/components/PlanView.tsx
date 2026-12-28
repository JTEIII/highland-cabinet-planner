import { useState, type PointerEvent } from 'react'
import { BathFixturePlan } from './BathFixtureGraphics'
import { PlanBackPanelMark, PlanEndPanelMark } from './PanelMarks'
import { FillerCallout, FillerHatchPattern } from './FillerGraphics'
import { useFillerHatchId } from './useFillerHatchId'
import { useSvgZoom } from './useSvgZoom'
import { ZoomBar } from './ZoomBar'
import { formatViewBox } from '../lib/zoom'
import { getSku, isBathFixtureSku } from '../lib/catalog'
import {
  computeWalkways,
  cornerFootprint,
  doorSwingGeometry,
  ghostVisibleOnPlanLayer,
  islandItemPlanRect,
  islandPlanBox,
  islandRotation,
  itemFootprint,
  hoodPlanLabel,
  itemOccupiesPlanRun,
  itemVisibleOnPlanLayer,
  planLabelAngleDeg,
  wallLabelDepth,
  planLayerItems,
  planLayerShowsIsland,
  planLayerShowsWalkways,
  planBounds,
  wallEndPoint,
  wallPoint,
  type PlanGhost,
  type PlanLayer,
} from '../lib/geometry'
import { layoutPolygonVertices } from '../lib/polygon'
import { formatInches } from '../lib/inches'
import { isSinkSku } from '../lib/geometry'
import { fitBoxLabel } from '../lib/labels'
import { islandItemFill, isPlanFiller, planItemLabelText } from '../lib/planLabels'
import { islandBackPanelMark, islandEndPanelMarks, wallEndPanelMarks } from '../lib/panelMarks'
import {
  FILLER_STROKE,
  clampPlanFillerBadgeAlongWall,
  fillerCalloutLabel,
  fillerStrokeWidth,
  fillerVisualDepthIn,
  planFillerBadgeHalfExtent,
  separatePlanFillerBadgeAlongs,
} from '../lib/fillerStyle'
import type { Layout, PlacedItem, Selection, Wall } from '../lib/types'

interface Props {
  layout: Layout
  selected: Selection | null
  selectedWallId: string
  onSelectWall: (wallId: string) => void
  onSelectItem: (sel: Selection) => void
  outlineOnly?: boolean
  ghost?: PlanGhost | null
  badge?: string | null
  onItemPointerDown?: (sel: Selection, event: PointerEvent) => void
  onOpeningPointerDown?: (wallId: string, openingId: string, event: PointerEvent) => void
  onSvgChange?: (node: SVGSVGElement | null) => void
  title?: string
  zoomable?: boolean
  onCancelDrag?: () => void
  layer?: PlanLayer
  crewBw?: boolean
}

function poly(points: { x: number; y: number }[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ')
}

function wallFill(wall: Wall, selectedWallId: string): string {
  return wall.id === selectedWallId ? '#1b3a4b' : '#3d5563'
}

function planTestId(zoomable: boolean, layer: PlanLayer): string | undefined {
  if (!zoomable) return undefined
  if (layer === 'lower') return 'plan-svg-lower'
  if (layer === 'upper') return 'plan-svg-upper'
  return 'plan-svg'
}

function planAriaLabel(layer: PlanLayer): string {
  if (layer === 'lower') return 'Top-down base cabinet plan'
  if (layer === 'upper') return 'Top-down upper cabinet plan'
  return 'Top-down cabinet plan'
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
  onSvgChange,
  title,
  zoomable = false,
  onCancelDrag,
  layer = 'all',
  crewBw = false,
}: Props) {
  const bounds = planBounds(layout)
  const walks = computeWalkways(layout)
  const fillerHatchId = useFillerHatchId()
  const [svg, setSvg] = useState<SVGSVGElement | null>(null)
  const zoom = useSvgZoom(bounds, svg, zoomable, onCancelDrag)
  const showIsland = planLayerShowsIsland(layer)
  const showWalkways = planLayerShowsWalkways(layer)
  const setSvgRef = (node: SVGSVGElement | null) => {
    setSvg(node)
    onSvgChange?.(node)
  }
  const focusPoint = () => {
    if (showIsland && selected?.wallId === 'island' && layout.island?.enabled) {
      const item = layout.island.items.find((row) => row.id === selected.itemId)
      if (item) {
        const rect = islandItemPlanRect(layout.island, item.offsetIn, item.widthIn, Math.min(item.depthIn || layout.island.depthIn, layout.island.depthIn))
        return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }
      }
      const box = islandPlanBox(layout.island)
      return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
    }
    const wall = layout.walls.find((row) => row.id === (selected?.wallId || selectedWallId)) ?? layout.walls[0]
    if (wall) {
      const visible = planLayerItems(wall.items, layer)
      const item = visible.find((row) => row.id === selected?.itemId)
        ?? visible.sort((a, b) => a.offsetIn - b.offsetIn)[0]
      if (item) {
        const upperOnly = itemOccupiesPlanRun(item, 'upper') && !itemOccupiesPlanRun(item, 'lower')
        return wallPoint(wall, item.offsetIn + item.widthIn / 2, Math.max(6, (item.depthIn || (upperOnly ? 12 : 24)) / 2))
      }
      return wallPoint(wall, wall.lengthIn / 2, 12)
    }
    return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }
  }
  const startItem = (sel: Selection, event: PointerEvent) => {
    event.stopPropagation()
    if (zoom.blockItemDragRef.current) return
    onItemPointerDown?.(sel, event)
  }
  const startOpening = (wallId: string, openingId: string, event: PointerEvent) => {
    event.stopPropagation()
    if (zoom.blockItemDragRef.current) return
    onOpeningPointerDown?.(wallId, openingId, event)
  }

  const renderFilledItem = (wall: Wall, item: PlacedItem) => {
    const sku = getSku(item.sku)
    const upperOnly = itemOccupiesPlanRun(item, 'upper') && !itemOccupiesPlanRun(item, 'lower')
    const filler = Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(sku?.isFiller)
    const visualDepth = filler ? fillerVisualDepthIn(item, upperOnly) : item.depthIn
    const drawItem = filler ? { ...item, depthIn: visualDepth } : item
    const fp = sku?.isCorner ? cornerFootprint(wall, item, layout) : itemFootprint(wall, drawItem, upperOnly)
    if (!fp) return null
    const isSel = selected?.itemId === item.id
    const cx = fp.points.reduce((s, p) => s + p.x, 0) / fp.points.length
    const cy = fp.points.reduce((s, p) => s + p.y, 0) / fp.points.length
    const fixture = isBathFixtureSku(item.sku)
    const labelDepth = fixture ? Math.min(6, Math.max(3, (item.depthIn || 24) * 0.18)) : null
    const labelPoint = labelDepth == null ? { x: cx, y: cy } : wallPoint(wall, item.offsetIn + item.widthIn / 2, labelDepth)
    const hoodLabel = hoodPlanLabel(item.sku)
    const fitted = fitBoxLabel(hoodLabel ?? item.sku, Math.max(item.widthIn, 6))
    const labelAngle = planLabelAngleDeg(wall)
    const rotateLabel = Math.abs(labelAngle) > 0.5
    return (
      <g
        key={item.id}
        className="zoom-item draggable"
        data-sku={item.sku}
        onClick={(e) => {
          e.stopPropagation()
          onSelectWall(wall.id)
          onSelectItem({ wallId: wall.id, itemId: item.id })
        }}
        onPointerDown={(e) => startItem({ wallId: wall.id, itemId: item.id }, e)}
      >
        {fixture ? (
          <BathFixturePlan wall={wall} item={item} selected={isSel} />
        ) : (
          <polygon
            points={poly(fp.points)}
            fill={hoodLabel ? 'none' : filler ? `url(#${fillerHatchId})` : sku?.isAppliance ? '#d9e4ea' : upperOnly ? '#e4eef3' : '#efe4cc'}
            stroke={isSel ? '#c45c26' : filler ? FILLER_STROKE : '#1b3a4b'}
            strokeWidth={isSel ? 1.6 : filler ? fillerStrokeWidth(item.widthIn) : hoodLabel ? 1.1 : 0.8}
            strokeDasharray={hoodLabel ? '2.4 1.5' : undefined}
          />
        )}
        {!filler && (
          <text
            x={labelPoint.x}
            y={labelPoint.y}
            textAnchor="middle"
            dominantBaseline="middle"
            className="svg-label"
            fontSize={fitted.fontSize}
            transform={rotateLabel ? `rotate(${labelAngle} ${labelPoint.x} ${labelPoint.y})` : undefined}
          >
            {hoodLabel ?? fitted.text}
          </text>
        )}
        {isSinkSku(item) && (
          <ellipse cx={cx} cy={cy + 2} rx={Math.min(8, item.widthIn / 4)} ry={5} fill="none" stroke="#1d6f9f" strokeWidth={0.7} />
        )}
        {wallEndPanelMarks(wall, item).map((mark) => (
          <PlanEndPanelMark key={`${item.id}-${mark.side}`} mark={mark} crewBw={crewBw} />
        ))}
      </g>
    )
  }

  const ghostDepth = ghost && (layer === 'upper' || (ghost.upper && !ghost.lower)) ? 12 : 24
  const showGhost = Boolean(ghost && ghostVisibleOnPlanLayer(ghost, layer))

  return (
    <>
    {title && (
      <div className="view-card-head">
        <h3>{title}</h3>
        {zoomable && (
          <ZoomBar
            zoom={zoom.zoom}
            onZoomOut={() => zoom.zoomOut(focusPoint())}
            onZoomIn={() => zoom.zoomIn(focusPoint())}
            onReset={zoom.resetZoom}
          />
        )}
      </div>
    )}
    <svg
      ref={setSvgRef}
      className={`plan-svg${zoom.zoom.scale > 1 ? ' zoom-active' : ''}${zoom.gestureLock ? ' dragging-active' : ''}`}
      viewBox={formatViewBox(zoom.viewBox)}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={planAriaLabel(layer)}
      data-testid={planTestId(zoomable, layer)}
      data-layer={layer}
      data-scale={zoom.zoom.scale}
      {...zoom.svgHandlers}
    >
      <defs>
        <FillerHatchPattern id={fillerHatchId} crewBw={crewBw} />
      </defs>
      <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} fill={crewBw ? '#ffffff' : '#f7f4ee'} />
      {(() => {
        const floor = layoutPolygonVertices(layout)
        if (!floor) return null
        return (
          <polygon
            className="plan-floor"
            points={poly(floor)}
            fill={crewBw ? '#ffffff' : '#eef3f6'}
            stroke="none"
          />
        )
      })()}
      {layout.walls.map((wall) => {
        const a = wallEndPoint(wall, 'start')
        const b = wallEndPoint(wall, 'end')
        const label = wallPoint(wall, wall.lengthIn / 2, wallLabelDepth(wall))
        const labelAngle = planLabelAngleDeg(wall)
        return (
          <g key={wall.id} onClick={() => onSelectWall(wall.id)} className="wall-hit">
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={crewBw ? '#000000' : wallFill(wall, selectedWallId)} strokeWidth={3.2} />
            <text
              x={label.x}
              y={label.y}
              textAnchor="middle"
              className="svg-label wall-name"
              fontSize={4.2}
              transform={Math.abs(labelAngle) > 0.5 ? `rotate(${labelAngle} ${label.x} ${label.y})` : undefined}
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
                  className="opening-hit draggable"
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectWall(wall.id)
                    onSelectItem({ wallId: wall.id, itemId: op.id })
                  }}
                  onPointerDown={(e) => startOpening(wall.id, op.id, e)}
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
                  {(() => {
                    const swing = doorSwingGeometry(wall, op)
                    if (!swing) return null
                    const stroke = crewBw ? '#000000' : isSel ? '#c45c26' : '#8a4b12'
                    return (
                      <g className="door-swing" data-swing={op.swing} data-hinge={op.hinge ?? 'start'}>
                        <line
                          className="door-leaf"
                          x1={swing.hinge.x}
                          y1={swing.hinge.y}
                          x2={swing.leafTip.x}
                          y2={swing.leafTip.y}
                          stroke={stroke}
                          strokeWidth={1.4}
                        />
                        <path
                          className="door-swing-arc"
                          d={swing.arcPath}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={1.1}
                        />
                      </g>
                    )
                  })()}
                </g>
              )
            })}
            {!outlineOnly && layer === 'all' && wall.items.filter((item) => itemOccupiesPlanRun(item, 'upper') && !itemOccupiesPlanRun(item, 'lower')).map((item) => {
              const sku = getSku(item.sku)
              const upperFiller = Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(sku?.isFiller)
              const fp = sku?.isCorner ? cornerFootprint(wall, item, layout) : itemFootprint(wall, { ...item, depthIn: upperFiller ? 12 : item.depthIn || 12 }, true)
              if (!fp) return null
              const isSel = selected?.itemId === item.id
              return (
                <polygon
                  key={`u-${item.id}`}
                  className="zoom-item draggable"
                  data-sku={item.sku}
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
                  onPointerDown={(e) => startItem({ wallId: wall.id, itemId: item.id }, e)}
                />
              )
            })}
            {!outlineOnly && (layer === 'all'
              ? wall.items.filter((item) => itemVisibleOnPlanLayer(item, 'lower'))
              : planLayerItems(wall.items, layer)
            ).map((item) => renderFilledItem(wall, item))}
          </g>
        )
      })}
      {showGhost && ghost && layout.walls.filter((wall) => wall.id === ghost.wallId).map((wall) => {
        const p1 = wallPoint(wall, ghost.offsetIn, 0)
        const p2 = wallPoint(wall, ghost.offsetIn + ghost.widthIn, 0)
        const p3 = wallPoint(wall, ghost.offsetIn + ghost.widthIn, ghostDepth)
        const p4 = wallPoint(wall, ghost.offsetIn, ghostDepth)
        return <polygon key="ghost" points={poly([p1, p2, p3, p4])} fill="rgba(196,92,38,0.25)" stroke="#c45c26" strokeDasharray="2 1.5" />
      })}
      {showGhost && ghost && ghost.wallId === 'island' && showIsland && layout.island?.enabled && (() => {
        const rect = islandItemPlanRect(layout.island, ghost.offsetIn, ghost.widthIn, layout.island.depthIn)
        return (
          <rect
            x={rect.x}
            y={rect.y}
            width={rect.w}
            height={rect.h}
            fill="rgba(196,92,38,0.25)"
            stroke="#c45c26"
            strokeDasharray="2 1.5"
          />
        )
      })()}
      {badge && (
        <text x={bounds.x + 8} y={bounds.y + 10} className="svg-label" fontSize={4.2}>{badge}</text>
      )}
      {showIsland && layout.island?.enabled && (() => {
        const island = layout.island
        const box = islandPlanBox(island)
        const rotation = islandRotation(island)
        const vertical = rotation === 90 || rotation === 270
        const labelX = island.backPanel
          ? (rotation === 90 || rotation === 270 ? box.x + box.w / 2 : box.x + box.w - 16)
          : (rotation === 90 ? box.x + box.w - 5 : rotation === 270 ? box.x + 5 : box.x + box.w / 2)
        const labelY = island.backPanel
          ? (rotation === 90 || rotation === 270 ? box.y + 16 : box.y + box.h / 2)
          : (rotation === 180 ? box.y + box.h - 4 : rotation === 0 ? box.y + 6 : box.y + box.h * 0.78)
        return (
        <g
          onClick={() => onSelectWall('island')}
          className="wall-hit"
        >
          <rect
            x={box.x}
            y={box.y}
            width={box.w}
            height={box.h}
            fill={selectedWallId === 'island' ? '#f3ead6' : '#efe4cc'}
            stroke={selectedWallId === 'island' ? '#c45c26' : '#1b3a4b'}
            strokeWidth={1}
          />
          {!outlineOnly && island.items.map((item) => {
            const islandFiller = Boolean(item.stockSku) || item.sku.startsWith('CUT-') || Boolean(getSku(item.sku)?.isFiller)
            const depth = islandFiller ? fillerVisualDepthIn(item, false, island.depthIn) : Math.min(item.depthIn || 24, island.depthIn)
            const rect = islandItemPlanRect(island, item.offsetIn, item.widthIn, depth)
            const fitted = fitBoxLabel(planItemLabelText(item), Math.max(item.widthIn, 6))
            const isSel = selected?.itemId === item.id
            const cx = rect.x + rect.w / 2
            const cy = rect.y + rect.h / 2
            const sinkRx = Math.min(8, item.widthIn / 4, (vertical ? rect.h : rect.w) / 2 - 1)
            const sinkRy = Math.min(5, (vertical ? rect.w : rect.h) / 2 - 1)
            return (
              <g
                key={item.id}
                className="zoom-item draggable"
                data-sku={item.sku}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectWall('island')
                  onSelectItem({ wallId: 'island', itemId: item.id })
                }}
                onPointerDown={(e) => startItem({ wallId: 'island', itemId: item.id }, e)}
              >
                <rect
                  x={rect.x}
                  y={rect.y}
                  width={rect.w}
                  height={rect.h}
                  fill={islandFiller ? `url(#${fillerHatchId})` : islandItemFill(item)}
                  stroke={isSel ? '#c45c26' : islandFiller ? FILLER_STROKE : '#1b3a4b'}
                  strokeWidth={isSel ? 1.4 : islandFiller ? fillerStrokeWidth(item.widthIn) : 0.7}
                />
                {!islandFiller && (
                  <text
                    x={cx}
                    y={cy}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="svg-label"
                    fontSize={fitted.fontSize}
                    transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
                  >
                    {fitted.text}
                  </text>
                )}
                {isSinkSku(item) && (
                  <ellipse
                    cx={cx}
                    cy={cy}
                    rx={Math.max(2, vertical ? sinkRy : sinkRx)}
                    ry={Math.max(2, vertical ? sinkRx : sinkRy)}
                    fill="none"
                    stroke="#1d6f9f"
                    strokeWidth={0.7}
                  />
                )}
                {islandEndPanelMarks(island, item).map((mark) => (
                  <PlanEndPanelMark key={`${item.id}-${mark.side}`} mark={mark} crewBw={crewBw} />
                ))}
              </g>
            )
          })}
          {(() => {
            const back = islandBackPanelMark(island)
            return back ? <PlanBackPanelMark mark={back} crewBw={crewBw} /> : null
          })()}
          <text
            x={labelX}
            y={labelY}
            textAnchor="middle"
            dominantBaseline="middle"
            className="svg-label"
            fontSize={4.2}
            transform={vertical ? `rotate(-90 ${labelX} ${labelY})` : undefined}
          >
            Island {formatInches(island.widthIn)} × {formatInches(island.depthIn)}
          </text>
        </g>
        )
      })()}
      {!outlineOnly && showWalkways && walks.map((walk, index) => {
        const vertical = Math.abs(walk.x2 - walk.x1) < 0.5
        const horizontal = Math.abs(walk.y2 - walk.y1) < 0.5
        const shift = index * 8
        return (
        <g key={walk.id} className="plan-walk">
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
            x={(walk.x1 + walk.x2) / 2 + (vertical ? 14 : 0)}
            y={(walk.y1 + walk.y2) / 2 + (horizontal ? -10 : 0) + shift}
            textAnchor="middle"
            className={`svg-label ${walk.status === 'ok' ? '' : 'warn'}`}
            fontSize={4.2}
          >
            {formatInches(walk.clearanceIn)} aisle
          </text>
        </g>
        )
      })}
      {!outlineOnly && (
        <g className="filler-callouts-layer">
          {layout.walls.flatMap((wall) => {
            const visible = layer === 'all'
              ? wall.items.filter((item) => itemVisibleOnPlanLayer(item, 'lower'))
              : planLayerItems(wall.items, layer)
            const fillers = visible.filter((item) => isPlanFiller(item))
            const spans = fillers.map((item) => {
              const label = fillerCalloutLabel(item)
              const halfExtent = planFillerBadgeHalfExtent(label, wall.dirX, wall.dirY)
              const minAlong = halfExtent + 2
              const maxAlong = wall.lengthIn - halfExtent - 2
              return {
                alongIn: clampPlanFillerBadgeAlongWall(item.offsetIn + item.widthIn / 2, wall.lengthIn, halfExtent),
                halfExtent,
                minAlong,
                maxAlong,
              }
            })
            const alongs = separatePlanFillerBadgeAlongs(spans)
            return fillers.map((item, index) => {
              const upperOnly = itemOccupiesPlanRun(item, 'upper') && !itemOccupiesPlanRun(item, 'lower')
              const visualDepth = fillerVisualDepthIn(item, upperOnly)
              const center = wallPoint(wall, item.offsetIn + item.widthIn / 2, visualDepth / 2)
              const badge = wallPoint(wall, alongs[index] ?? item.offsetIn + item.widthIn / 2, visualDepth + 9)
              return (
                <FillerCallout
                  key={item.id}
                  x={badge.x}
                  y={badge.y}
                  leaderX={center.x}
                  leaderY={center.y}
                  label={fillerCalloutLabel(item)}
                />
              )
            })
          })}
          {showIsland && layout.island?.enabled && layout.island.items.filter((item) => isPlanFiller(item)).map((item) => {
            const island = layout.island
            if (!island) return null
            const rotation = islandRotation(island)
            const depth = fillerVisualDepthIn(item, false, island.depthIn)
            const rect = islandItemPlanRect(island, item.offsetIn, item.widthIn, depth)
            const cx = rect.x + rect.w / 2
            const cy = rect.y + rect.h / 2
            const badge = rotation === 90
              ? { x: rect.x - 9, y: cy }
              : rotation === 270
                ? { x: rect.x + rect.w + 9, y: cy }
                : rotation === 180
                  ? { x: cx, y: rect.y - 9 }
                  : { x: cx, y: rect.y + rect.h + 9 }
            return (
              <FillerCallout
                key={item.id}
                x={badge.x}
                y={badge.y}
                leaderX={cx}
                leaderY={cy}
                label={fillerCalloutLabel(item)}
              />
            )
          })}
        </g>
      )}
    </svg>
    </>
  )
}
