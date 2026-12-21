import { useState, type PointerEvent } from 'react'
import { BathFixtureElevation } from './BathFixtureGraphics'
import { useSvgZoom } from './useSvgZoom'
import { ZoomBar } from './ZoomBar'
import { formatViewBox } from '../lib/zoom'
import { getSku, isBathFixtureSku } from '../lib/catalog'
import { elevationBoxes, hoodClearance, openingRect } from '../lib/geometry'
import { formatInches } from '../lib/inches'
import { fitBoxLabel } from '../lib/labels'
import { upperBottomIn, upperTopIn } from '../lib/rooms'
import type { Layout, Selection, Wall } from '../lib/types'

interface Props {
  layout: Layout
  wall: Wall
  selected: Selection | null
  onSelectItem: (sel: Selection) => void
  ghost?: { offsetIn: number; widthIn: number } | null
  badge?: string | null
  onItemPointerDown?: (sel: Selection, event: PointerEvent) => void
  onOpeningPointerDown?: (wallId: string, openingId: string, event: PointerEvent) => void
  onSvgChange?: (node: SVGSVGElement | null) => void
  title?: string
  zoomable?: boolean
  onCancelDrag?: () => void
}

function counterSpans(wall: Wall): { start: number; end: number }[] {
  return wall.items
    .filter((item) => item.run !== 'upper' && !isBathFixtureSku(item.sku) && item.sku !== 'FRIDGE36' && !item.sku.startsWith('REP'))
    .map((item) => ({ start: item.offsetIn, end: item.offsetIn + item.widthIn }))
    .sort((a, b) => a.start - b.start)
}

function dimensionTicks(lengthIn: number): number[] {
  const step = lengthIn > 144 ? 24 : 12
  const ticks = [0]
  for (let mark = step; mark < lengthIn - 0.01; mark += step) ticks.push(mark)
  if (ticks[ticks.length - 1] !== lengthIn) ticks.push(lengthIn)
  return ticks
}

export function ElevationView({ layout, wall, selected, onSelectItem, ghost = null, badge = null, onItemPointerDown, onOpeningPointerDown, onSvgChange, title, zoomable = false, onCancelDrag }: Props) {
  const room = layout.room
  const padX = 10
  const padY = 12
  const width = wall.lengthIn + padX * 2
  const height = room.ceilingHeightIn + padY * 2 + 22
  const boxes = elevationBoxes(wall, room)
  const hood = hoodClearance(wall, room)
  const upperBottom = upperBottomIn(room)
  const upperTop = upperTopIn(room)
  const bathWall = layout.preset === 'bath-vanity' || wall.items.some((item) => isBathFixtureSku(item.sku))
  const hasKitchenUppers = wall.items.some((item) => {
    const sku = getSku(item.sku)
    return item.run === 'upper' && Boolean(sku && !sku.isSynthetic && sku.placement === 'upper')
  })
  const spans = counterSpans(wall)
  const showFullKitchenBands = !bathWall
  const showLocalCounter = bathWall && spans.length > 0

  const yFromFloor = (inchesFromFloor: number) => padY + (room.ceilingHeightIn - inchesFromFloor)
  const floorY = yFromFloor(0)
  const dimY = floorY + 8
  const bounds = { x: 0, y: 0, w: width, h: height }
  const [svg, setSvg] = useState<SVGSVGElement | null>(null)
  const zoom = useSvgZoom(bounds, svg, zoomable, onCancelDrag)
  const setSvgRef = (node: SVGSVGElement | null) => {
    setSvg(node)
    onSvgChange?.(node)
  }
  const focusPoint = () => {
    const box = boxes.find((row) => row.item.id === selected?.itemId) ?? boxes[0]
    if (box) return { x: padX + box.x + box.w / 2, y: padY + box.y + box.h / 2 }
    return { x: padX + wall.lengthIn / 2, y: height / 2 }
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
      className={`elev-svg${zoom.zoom.scale > 1 ? ' zoom-active' : ''}${zoom.gestureLock ? ' dragging-active' : ''}`}
      viewBox={formatViewBox(zoom.viewBox)}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${wall.name} front elevation`}
      data-testid={zoomable ? 'elev-svg' : undefined}
      data-scale={zoom.zoom.scale}
      {...zoom.svgHandlers}
    >
      <rect x={0} y={0} width={width} height={height} fill="#f7f4ee" />
      <rect x={padX} y={padY} width={wall.lengthIn} height={room.ceilingHeightIn} fill="#fffdf8" stroke="#1b3a4b" strokeWidth={0.6} />
      <line x1={padX} y1={floorY} x2={padX + wall.lengthIn} y2={floorY} stroke="#1b3a4b" strokeWidth={1.2} />
      {showFullKitchenBands && (
        <>
          <rect
            x={padX}
            y={yFromFloor(room.toeKickIn)}
            width={wall.lengthIn}
            height={room.toeKickIn}
            fill="#e7dfd0"
            opacity={0.7}
          />
          <rect
            x={padX}
            y={yFromFloor(room.counterHeightIn)}
            width={wall.lengthIn}
            height={room.topThicknessIn}
            fill="#c4b49a"
            opacity={0.72}
          />
          <rect
            x={padX}
            y={yFromFloor(upperBottom)}
            width={wall.lengthIn}
            height={room.backsplashGapIn}
            fill="#eef4f7"
            opacity={0.7}
          />
          <line
            x1={padX}
            y1={yFromFloor(upperTop)}
            x2={padX + wall.lengthIn}
            y2={yFromFloor(upperTop)}
            stroke="#5b7c8d"
            strokeDasharray="2 1.5"
            strokeWidth={0.5}
          />
          <text x={padX + 1} y={yFromFloor(room.counterHeightIn) - 1} className="svg-tiny">
            {formatInches(room.counterHeightIn)} counter
          </text>
          <text x={padX + 1} y={yFromFloor(upperBottom) - 1} className="svg-tiny">
            {formatInches(room.backsplashGapIn)} backsplash
          </text>
          <text x={padX + 1} y={yFromFloor(upperTop) - 1} className="svg-tiny">
            uppers {formatInches(room.upperHeightIn)} · top {formatInches(upperTop)}
          </text>
        </>
      )}
      {showLocalCounter && spans.map((span) => (
        <g key={`counter-${span.start}-${span.end}`}>
          <rect
            x={padX + span.start}
            y={yFromFloor(room.counterHeightIn)}
            width={Math.max(0.4, span.end - span.start)}
            height={room.topThicknessIn}
            fill="#c4b49a"
            opacity={0.8}
          />
          {hasKitchenUppers && (
            <rect
              x={padX + span.start}
              y={yFromFloor(upperBottom)}
              width={Math.max(0.4, span.end - span.start)}
              height={room.backsplashGapIn}
              fill="#eef4f7"
              opacity={0.55}
            />
          )}
        </g>
      ))}

      {wall.openings.map((op) => {
        const r = openingRect(op, room.ceilingHeightIn)
        const isSel = selected?.itemId === op.id
        return (
          <g
            key={op.id}
            className="opening-hit draggable"
            onClick={() => onSelectItem({ wallId: wall.id, itemId: op.id })}
            onPointerDown={(e) => startOpening(wall.id, op.id, e)}
          >
            <rect
              x={padX + r.x}
              y={padY + r.y}
              width={r.w}
              height={r.h}
              fill={op.kind === 'window' ? '#d7ebf5' : '#f3e2cf'}
              stroke={isSel ? '#c45c26' : op.kind === 'window' ? '#1d6f9f' : '#8a4b12'}
              strokeWidth={isSel ? 1.2 : 0.7}
            />
            <text x={padX + r.x + r.w / 2} y={padY + r.y + r.h / 2} textAnchor="middle" className="svg-tiny">
              {op.kind === 'window' ? 'WIN' : 'DOOR'} {formatInches(op.widthIn)}
            </text>
          </g>
        )
      })}

      {boxes.map((box) => {
        const isSel = selected?.itemId === box.item.id
        const fixture = isBathFixtureSku(box.item.sku)
        const filler = box.kind === 'filler' || Boolean(box.item.stockSku)
        const fill =
          box.kind === 'tall'
            ? '#e4d3b0'
            : box.kind === 'wall'
              ? '#f3ead6'
              : box.kind === 'appliance'
                ? '#d5e2ea'
                : filler
                  ? '#f3d2a2'
                  : '#efe4cc'
        return (
          <g
            key={box.item.id}
            onClick={() => onSelectItem({ wallId: wall.id, itemId: box.item.id })}
            onPointerDown={(e) => startItem({ wallId: wall.id, itemId: box.item.id }, e)}
            className="elev-item draggable"
          >
            {fixture ? (
              <>
                <rect
                  x={padX + box.x}
                  y={padY + box.y}
                  width={box.w}
                  height={box.h}
                  fill="transparent"
                />
                <BathFixtureElevation item={box.item} x={padX + box.x} floorY={floorY} selected={isSel} />
              </>
            ) : (
              <>
                <clipPath id={`clip-${box.item.id}`}>
                  <rect x={padX + box.x + 0.55} y={padY + box.y + 0.4} width={Math.max(0.4, box.w - 1.1)} height={Math.max(0.4, box.h - 0.8)} />
                </clipPath>
                <rect
                  x={padX + box.x}
                  y={padY + box.y}
                  width={box.w}
                  height={box.h}
                  fill={fill}
                  stroke={isSel ? '#c45c26' : '#1b3a4b'}
                  strokeWidth={isSel ? 1.2 : 0.6}
                />
                {box.kind === 'base' && (
                  <line
                    x1={padX + box.x}
                    y1={padY + box.y + box.h - room.toeKickIn}
                    x2={padX + box.x + box.w}
                    y2={padY + box.y + box.h - room.toeKickIn}
                    stroke="#1b3a4b"
                    strokeWidth={0.4}
                  />
                )}
              </>
            )}
            <text
              x={padX + box.x + box.w / 2}
              y={fixture ? padY + box.y - 1.6 : padY + box.y + Math.min(box.h / 2, 10)}
              textAnchor="middle"
              className="svg-label"
              clipPath={fixture ? undefined : `url(#clip-${box.item.id})`}
              fontSize={fitBoxLabel(filler ? box.item.label ?? `F ${box.item.widthIn}"` : box.item.sku, box.w).fontSize}
            >
              {fitBoxLabel(filler ? box.item.label ?? `F ${box.item.widthIn}"` : box.item.sku, box.w).text}
            </text>
            {!fixture && box.w >= 12 && (
              <text
                x={padX + box.x + box.w / 2}
                y={padY + box.y + Math.min(box.h / 2, 10) + 5}
                textAnchor="middle"
                className="svg-tiny"
              >
                {getSku(box.item.sku)?.category.includes('Sink') ? `sink · ${formatInches(box.item.widthIn)}` : formatInches(box.item.widthIn)}
              </text>
            )}
          </g>
        )
      })}

      {ghost && (
        <rect
          x={padX + ghost.offsetIn}
          y={padY + 8}
          width={ghost.widthIn}
          height={room.ceilingHeightIn - 16}
          fill="rgba(196,92,38,0.18)"
          stroke="#c45c26"
          strokeDasharray="2 1.5"
        />
      )}
      {badge && (
        <text x={padX + 2} y={padY + 8} className="svg-label" fontSize={4.2}>{badge}</text>
      )}

      {hood && (
        <text
          x={padX + hood.range.offsetIn + hood.range.widthIn / 2}
          y={yFromFloor(room.counterHeightIn + hood.clearanceIn / 2)}
          textAnchor="middle"
          className={`svg-label ${hood.clearanceIn < hood.requiredIn ? 'warn' : ''}`}
          fontSize={4.2}
        >
          {formatInches(hood.clearanceIn)} clr
        </text>
      )}

      <line x1={padX} y1={dimY} x2={padX + wall.lengthIn} y2={dimY} stroke="#1b3a4b" strokeWidth={0.6} />
      {dimensionTicks(wall.lengthIn).map((tick) => (
        <g key={`tick-${tick}`}>
          <line x1={padX + tick} y1={dimY - 2.2} x2={padX + tick} y2={dimY + 2.2} stroke="#1b3a4b" strokeWidth={0.6} />
          {(tick === 0 || tick === wall.lengthIn || tick % 24 === 0) && (
            <text x={padX + tick} y={dimY + 7} textAnchor="middle" className="svg-tiny">
              {formatInches(tick)}
            </text>
          )}
        </g>
      ))}
      <text x={padX + wall.lengthIn / 2} y={height - 2} textAnchor="middle" className="svg-label" fontSize={4.2}>
        {wall.name} · {formatInches(wall.lengthIn)}
      </text>
    </svg>
    </>
  )
}
