import { getSku } from '../lib/catalog'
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
}

export function ElevationView({ layout, wall, selected, onSelectItem }: Props) {
  const room = layout.room
  const padX = 10
  const padY = 12
  const width = wall.lengthIn + padX * 2
  const height = room.ceilingHeightIn + padY * 2 + 8
  const boxes = elevationBoxes(wall, room)
  const hood = hoodClearance(wall, room)
  const upperBottom = upperBottomIn(room)
  const upperTop = upperTopIn(room)

  const yFromFloor = (inchesFromFloor: number) => padY + (room.ceilingHeightIn - inchesFromFloor)

  return (
    <svg
      className="elev-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${wall.name} front elevation`}
    >
      <rect x={0} y={0} width={width} height={height} fill="#f7f4ee" />
      <rect x={padX} y={padY} width={wall.lengthIn} height={room.ceilingHeightIn} fill="#fffdf8" stroke="#1b3a4b" strokeWidth={0.6} />
      <line x1={padX} y1={yFromFloor(0)} x2={padX + wall.lengthIn} y2={yFromFloor(0)} stroke="#1b3a4b" strokeWidth={1.2} />
      <rect
        x={padX}
        y={yFromFloor(room.toeKickIn)}
        width={wall.lengthIn}
        height={room.toeKickIn}
        fill="#e7dfd0"
      />
      <rect
        x={padX}
        y={yFromFloor(room.counterHeightIn)}
        width={wall.lengthIn}
        height={room.topThicknessIn}
        fill="#c4b49a"
      />
      <rect
        x={padX}
        y={yFromFloor(upperBottom)}
        width={wall.lengthIn}
        height={room.backsplashGapIn}
        fill="#eef4f7"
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

      {wall.openings.map((op) => {
        const r = openingRect(op, room.ceilingHeightIn)
        return (
          <g key={op.id}>
            <rect
              x={padX + r.x}
              y={padY + r.y}
              width={r.w}
              height={r.h}
              fill={op.kind === 'window' ? '#d7ebf5' : '#f3e2cf'}
              stroke={op.kind === 'window' ? '#1d6f9f' : '#8a4b12'}
              strokeWidth={0.7}
            />
            <text x={padX + r.x + r.w / 2} y={padY + r.y + r.h / 2} textAnchor="middle" className="svg-tiny">
              {op.kind === 'window' ? 'WIN' : 'DOOR'} {formatInches(op.widthIn)}
            </text>
          </g>
        )
      })}

      {boxes.map((box) => {
        const isSel = selected?.itemId === box.item.id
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
            className="elev-item"
          >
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
            <text
              x={padX + box.x + box.w / 2}
              y={padY + box.y + Math.min(box.h / 2, 10)}
              textAnchor="middle"
              className="svg-label"
              fontSize={fitBoxLabel(filler ? box.item.label ?? `F ${box.item.widthIn}"` : box.item.sku, box.w).fontSize}
            >
              {fitBoxLabel(filler ? box.item.label ?? `F ${box.item.widthIn}"` : box.item.sku, box.w).text}
            </text>
            {box.w >= 12 && (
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

      {hood && (
        <text
          x={padX + hood.range.offsetIn + hood.range.widthIn / 2}
          y={yFromFloor(room.counterHeightIn + hood.clearanceIn / 2)}
          textAnchor="middle"
          className={`svg-label ${hood.clearanceIn < hood.requiredIn ? 'warn' : ''}`}
        >
          {formatInches(hood.clearanceIn)} clr
        </text>
      )}

      <text x={padX + wall.lengthIn / 2} y={height - 2} textAnchor="middle" className="svg-label">
        {wall.name} · {formatInches(wall.lengthIn)}
      </text>
    </svg>
  )
}
