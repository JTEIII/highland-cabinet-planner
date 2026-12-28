import { useState, type PointerEvent } from 'react'
import { BathFixtureElevation } from './BathFixtureGraphics'
import { CabinetFaceElevation } from './CabinetFaceElevation'
import { ElevationBackPanelBadge, ElevationEndPanelMark } from './PanelMarks'
import { FillerCallout, FillerHatchPattern } from './FillerGraphics'
import { useFillerHatchId } from './useFillerHatchId'
import { useSvgZoom } from './useSvgZoom'
import { ZoomBar } from './ZoomBar'
import { formatViewBox } from '../lib/zoom'
import { cabinetFaceHeightIn, cabinetFacePalette, isCabinetFaceSku } from '../lib/cabinetFaces'
import { getSku, isBathFixtureSku } from '../lib/catalog'
import { elevationBoxes, hoodClearance, hoodSideGaps, isRangeHoodSku, openingRect } from '../lib/geometry'
import { elevationDepTag, elevationEndPanelSides } from '../lib/panelMarks'
import {
  dimensionTicks,
  ELEVATION_PAD_X,
  ELEVATION_PAD_Y,
  elevationMirrored,
  elevationTickAnchor,
  elevationTickShowsLabel,
  elevationTickVisualX,
  elevationViewSize,
  elevationVisualX,
} from '../lib/elevationLayout'
import {
  FILLER_CALLOUT_TEXT,
  FILLER_STROKE,
  fillerCalloutLabel,
  fillerCalloutSize,
  fillerStrokeWidth,
  placeElevationFillerCallout,
  type CalloutRect,
} from '../lib/fillerStyle'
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
  crewBw?: boolean
}

function counterSpans(wall: Wall): { start: number; end: number }[] {
  return wall.items
    .filter((item) => item.run !== 'upper' && !isBathFixtureSku(item.sku) && item.sku !== 'FRIDGE36' && !item.sku.startsWith('REP'))
    .map((item) => ({ start: item.offsetIn, end: item.offsetIn + item.widthIn }))
    .sort((a, b) => a.start - b.start)
}

export function ElevationView({ layout, wall, selected, onSelectItem, ghost = null, badge = null, onItemPointerDown, onOpeningPointerDown, onSvgChange, title, zoomable = false, onCancelDrag, crewBw = false }: Props) {
  const room = layout.room
  const padX = ELEVATION_PAD_X
  const padY = ELEVATION_PAD_Y
  const { width, height } = elevationViewSize(wall.lengthIn, room.ceilingHeightIn)
  const mirrored = elevationMirrored(wall)
  const visualX = (offsetIn: number, widthIn: number) => elevationVisualX(wall, offsetIn, widthIn)
  const boxes = elevationBoxes(wall, room).map((box) => ({ ...box, x: visualX(box.item.offsetIn, box.item.widthIn) }))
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
  const fillerCallouts = (() => {
    const obstacles: CalloutRect[] = wall.openings.map((op) => {
      const rect = openingRect(op, room.ceilingHeightIn)
      return { x: padX + visualX(op.offsetIn, op.widthIn), y: padY + rect.y, w: rect.w, h: rect.h }
    })
    const placed: CalloutRect[] = []
    const spots = new Map<string, { x: number; y: number; leaderX: number; leaderY: number; label: string }>()
    const narrow = boxes
      .filter((box) => {
        const filler = box.kind === 'filler' || Boolean(box.item.stockSku)
        return filler && (box.w < 6 || fillerCalloutSize(fillerCalloutLabel(box.item)).w > box.w - 0.4)
      })
      .sort((a, b) => a.x - b.x || a.y - b.y)
    for (const box of narrow) {
      const label = fillerCalloutLabel(box.item)
      const leaderX = padX + box.x + box.w / 2
      const upper = box.item.run === 'upper'
      const spot = placeElevationFillerCallout({
        leaderX,
        preferredY: upper ? yFromFloor(upperBottom) + 5 : yFromFloor(room.counterHeightIn + room.backsplashGapIn * 0.62),
        label,
        viewWidth: width,
        minY: yFromFloor(upperBottom),
        maxY: yFromFloor(room.counterHeightIn),
        obstacles: [...obstacles, ...placed],
      })
      const size = fillerCalloutSize(label)
      placed.push({ x: spot.x - size.w / 2, y: spot.y - size.h / 2, w: size.w, h: size.h })
      spots.set(box.item.id, {
        ...spot,
        leaderX,
        leaderY: upper ? padY + box.y + box.h : padY + box.y,
        label,
      })
    }
    return spots
  })()
  const dimY = floorY + 8
  const bounds = { x: 0, y: 0, w: width, h: height }
  const fillerHatchId = useFillerHatchId()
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
      <defs>
        <FillerHatchPattern id={fillerHatchId} crewBw={crewBw} />
      </defs>
      <rect x={0} y={0} width={width} height={height} fill={crewBw ? '#ffffff' : '#f7f4ee'} />
      {wall.id === 'island' && layout.island?.backPanel && (
        <ElevationBackPanelBadge x={padX} y={2.2} crewBw={crewBw} />
      )}
      <rect x={padX} y={padY} width={wall.lengthIn} height={room.ceilingHeightIn} fill="#ffffff" stroke={crewBw ? '#000000' : '#1b3a4b'} strokeWidth={0.6} />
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
            x={padX + visualX(span.start, span.end - span.start)}
            y={yFromFloor(room.counterHeightIn)}
            width={Math.max(0.4, span.end - span.start)}
            height={room.topThicknessIn}
            fill="#c4b49a"
            opacity={0.8}
          />
          {hasKitchenUppers && (
            <rect
              x={padX + visualX(span.start, span.end - span.start)}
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
        const openX = visualX(op.offsetIn, op.widthIn)
        const isSel = selected?.itemId === op.id
        return (
          <g
            key={op.id}
            className="opening-hit draggable"
            onClick={() => onSelectItem({ wallId: wall.id, itemId: op.id })}
            onPointerDown={(e) => startOpening(wall.id, op.id, e)}
          >
            <rect
              x={padX + openX}
              y={padY + r.y}
              width={r.w}
              height={r.h}
              fill={op.kind === 'window' ? '#d7ebf5' : '#f3e2cf'}
              stroke={isSel ? '#c45c26' : op.kind === 'window' ? '#1d6f9f' : '#8a4b12'}
              strokeWidth={isSel ? 1.2 : 0.7}
            />
            <text x={padX + openX + r.w / 2} y={padY + r.y + r.h / 2} textAnchor="middle" className="svg-tiny">
              {op.kind === 'window' ? 'WIN' : 'DOOR'} {formatInches(op.widthIn)}
            </text>
          </g>
        )
      })}

      {boxes.map((box) => {
        const isSel = selected?.itemId === box.item.id
        const fixture = isBathFixtureSku(box.item.sku)
        const filler = box.kind === 'filler' || Boolean(box.item.stockSku)
        const fillerLabel = filler ? fillerCalloutLabel(box.item) : ''
        const narrowFiller = filler && (box.w < 6 || fillerCalloutSize(fillerLabel).w > box.w - 0.4)
        const fill =
          box.kind === 'tall'
            ? '#e4d3b0'
            : box.kind === 'wall'
              ? '#f3ead6'
              : box.kind === 'appliance'
                ? '#d5e2ea'
                : filler
                  ? `url(#${fillerHatchId})`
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
                  fill={isRangeHoodSku(box.item.sku) ? 'none' : fill}
                  stroke={isSel ? '#c45c26' : filler ? FILLER_STROKE : isRangeHoodSku(box.item.sku) ? 'none' : '#1b3a4b'}
                  strokeWidth={isSel ? 1.2 : filler ? fillerStrokeWidth(box.w) : 0.6}
                />
                {box.kind === 'base' && !box.item.sku.startsWith('KD') && (
                  <line
                    x1={padX + box.x}
                    y1={padY + box.y + box.h - room.toeKickIn}
                    x2={padX + box.x + box.w}
                    y2={padY + box.y + box.h - room.toeKickIn}
                    stroke="#1b3a4b"
                    strokeWidth={0.4}
                  />
                )}
                {box.item.sku.startsWith('KD') && (
                  <rect
                    x={padX + box.x}
                    y={yFromFloor(room.baseHeightIn - (box.item.heightIn || 7.5))}
                    width={box.w}
                    height={room.baseHeightIn - (box.item.heightIn || 7.5)}
                    fill="none"
                    stroke="#1b3a4b"
                    strokeDasharray="2 1.4"
                    strokeWidth={0.55}
                  />
                )}
                {isCabinetFaceSku(box.item.sku) && !filler && (
                  <CabinetFaceElevation
                    sku={box.item.sku}
                    x={padX + box.x}
                    y={padY + box.y}
                    width={box.w}
                    height={cabinetFaceHeightIn(box.item.sku, box.h, room.toeKickIn)}
                    crewBw={crewBw}
                  />
                )}
                {isRangeHoodSku(box.item.sku) && (
                  <>
                    <polygon
                      points={`${padX + box.x + box.w * 0.12},${padY + box.y} ${padX + box.x + box.w * 0.88},${padY + box.y} ${padX + box.x + box.w},${padY + box.y + box.h} ${padX + box.x},${padY + box.y + box.h}`}
                      fill={crewBw ? '#ffffff' : '#d5e2ea'}
                      stroke={crewBw ? '#000000' : '#1b3a4b'}
                      strokeWidth={0.7}
                    />
                    <rect
                      x={padX + box.x + Math.max(2, box.w * 0.28)}
                      y={yFromFloor(upperTop)}
                      width={Math.max(6, box.w * 0.44)}
                      height={Math.max(2, yFromFloor(room.ceilingHeightIn - box.y) - yFromFloor(upperTop))}
                      fill={crewBw ? '#ffffff' : '#d5e2ea'}
                      stroke={crewBw ? '#000000' : '#1b3a4b'}
                      strokeWidth={0.55}
                    />
                  </>
                )}
              </>
            )}
            {!narrowFiller && (() => {
              const faceCabinet = isCabinetFaceSku(box.item.sku) && !filler && !fixture
              const skuFit = filler ? { text: fillerLabel, fontSize: 4 } : fitBoxLabel(box.item.sku, box.w)
              const toeKickLabel = faceCabinet && (/^(2DB|3DB|VDB|BWRC)/.test(box.item.sku) || box.item.sku === 'BMC30' || box.item.sku === 'SP09')
              const showWidth = !fixture && box.w >= 12 && box.h >= 12 && !toeKickLabel
              const widthText = showWidth
                ? (getSku(box.item.sku)?.category.includes('Sink') ? `sink · ${formatInches(box.item.widthIn)}` : formatInches(box.item.widthIn))
                : ''
              const faceH = faceCabinet ? cabinetFaceHeightIn(box.item.sku, box.h, room.toeKickIn) : box.h
              const labelY = fixture
                ? padY + box.y - 1.6
                : faceCabinet && box.h < 12
                  ? padY + box.y - 1.4
                  : toeKickLabel
                    ? padY + box.y + box.h - 1.35
                    : faceCabinet
                      ? padY + box.y + faceH - (showWidth ? 6.4 : 3.6)
                      : padY + box.y + (box.h < 12 ? box.h / 2 + 1.1 : Math.min(box.h / 2, 10))
              const halo = cabinetFacePalette(crewBw).halo
              const skuText = toeKickLabel && box.w >= 14 ? `${skuFit.text} ${formatInches(box.item.widthIn)}` : skuFit.text
              const pillW = Math.min(box.w - 0.8, Math.max(skuText.length, widthText.length) * skuFit.fontSize * 0.62 + 2.2)
              const pillH = toeKickLabel ? 4.1 : showWidth ? 11.2 : 5.6
              return (
                <>
                  {faceCabinet && (
                    <rect
                      className="cabinet-label-halo"
                      x={padX + box.x + box.w / 2 - pillW / 2}
                      y={toeKickLabel ? labelY - 3.1 : labelY - skuFit.fontSize}
                      width={pillW}
                      height={pillH}
                      rx={1.1}
                      fill={halo}
                      fillOpacity={crewBw ? 1 : 0.9}
                      stroke="none"
                    />
                  )}
                  <text
                    x={padX + box.x + box.w / 2}
                    y={labelY}
                    textAnchor="middle"
                    className="svg-label"
                    clipPath={fixture || filler || faceCabinet ? undefined : `url(#clip-${box.item.id})`}
                    fontSize={toeKickLabel ? Math.min(skuFit.fontSize, 3.1) : skuFit.fontSize}
                    fontWeight={filler || faceCabinet ? 700 : undefined}
                    fill={filler ? FILLER_CALLOUT_TEXT : crewBw ? '#000000' : undefined}
                  >
                    {skuText}
                  </text>
                  {showWidth && (
                    <text
                      x={padX + box.x + box.w / 2}
                      y={faceCabinet ? labelY + 4.4 : padY + box.y + Math.min(box.h / 2, 10) + 5}
                      textAnchor="middle"
                      className="svg-tiny"
                      fill={crewBw ? '#000000' : undefined}
                    >
                      {widthText}
                    </text>
                  )}
                </>
              )
            })()}
            {(() => {
              const sides = elevationEndPanelSides(wall, box.item)
              if (!sides.left && !sides.right) return null
              const leftX = padX + box.x
              const rightX = padX + box.x + box.w
              const topY = padY + box.y
              return (
                <>
                  {sides.left && (
                    <ElevationEndPanelMark
                      x={leftX}
                      y={topY}
                      h={box.h}
                      side="left"
                      tag={elevationDepTag(leftX, topY, box.w, width, 'left')}
                      crewBw={crewBw}
                    />
                  )}
                  {sides.right && (
                    <ElevationEndPanelMark
                      x={rightX}
                      y={topY}
                      h={box.h}
                      side="right"
                      tag={elevationDepTag(rightX, topY, box.w, width, 'right')}
                      crewBw={crewBw}
                    />
                  )}
                </>
              )
            })()}
          </g>
        )
      })}

      {[...fillerCallouts.values()].map((spot) => (
        <FillerCallout
          key={`filler-callout-${spot.leaderX}-${spot.leaderY}`}
          x={spot.x}
          y={spot.y}
          leaderX={spot.leaderX}
          leaderY={spot.leaderY}
          label={spot.label}
        />
      ))}

      {ghost && (
        <rect
          x={padX + visualX(ghost.offsetIn, ghost.widthIn)}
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
          x={padX + visualX(hood.range.offsetIn, hood.range.widthIn) + hood.range.widthIn / 2}
          y={yFromFloor(room.counterHeightIn + hood.clearanceIn / 2)}
          textAnchor="middle"
          className={`svg-label ${hood.clearanceIn < hood.requiredIn ? 'warn' : ''}`}
          fontSize={4.2}
        >
          {formatInches(hood.clearanceIn)} clr
        </text>
      )}

      <line x1={padX} y1={dimY} x2={padX + wall.lengthIn} y2={dimY} stroke="#1b3a4b" strokeWidth={0.6} />
      {wall.items.filter((item) => isRangeHoodSku(item.sku)).flatMap((hoodItem) =>
        hoodSideGaps(wall, hoodItem).map((gap) => {
          const x1 = padX + visualX(gap.startIn, 0)
          const x2 = padX + visualX(gap.endIn, 0)
          const left = Math.min(x1, x2)
          const right = Math.max(x1, x2)
          const y = yFromFloor(upperBottom) + 4
          return (
            <g key={`hood-gap-${hoodItem.id}-${gap.startIn}`} className="hood-gap-callout">
              <line x1={left} y1={y} x2={right} y2={y} stroke="#1b3a4b" strokeWidth={0.55} />
              <text x={(left + right) / 2} y={y - 1.6} textAnchor="middle" className="svg-label" fontSize={4.4} fontWeight={700}>
                {formatInches(gap.gapIn)}
              </text>
            </g>
          )
        }),
      )}

      {dimensionTicks(wall.lengthIn).map((tick) => {
        const x = elevationTickVisualX(tick, wall.lengthIn, mirrored)
        return (
        <g key={`tick-${tick}`}>
          <line x1={x} y1={dimY - 2.2} x2={x} y2={dimY + 2.2} stroke="#1b3a4b" strokeWidth={0.6} />
          {elevationTickShowsLabel(tick, wall.lengthIn) && (
            <text x={x} y={dimY + 7} textAnchor={elevationTickAnchor(tick, wall.lengthIn, mirrored)} className="svg-tiny">
              {formatInches(tick)}
            </text>
          )}
        </g>
        )
      })}
      <text x={padX + wall.lengthIn / 2} y={height - 2} textAnchor="middle" className="svg-label" fontSize={4.2}>
        {wall.name} · {formatInches(wall.lengthIn)}
      </text>
    </svg>
    </>
  )
}
