import { useMemo, useState } from 'react'
import { orderListCsv, orderListTsv, projectBomToCsv } from '../lib/bom'
import { finishCode, upperFinishOf } from '../lib/finishes'
import { formatInches } from '../lib/inches'
import { islandOrientationLabel } from '../lib/geometry'
import { newId } from '../lib/ids'
import { buildProjectOrder, buildReviewCards, buildRoomOrder, summarizeOrderByFinish } from '../lib/orderBom'
import { roomCabinetCount } from '../lib/project'
import { downloadText, exportProjectJson } from '../lib/storage'
import {
  defaultTrimFinish,
  MAX_TRIM_ITEMS,
  MAX_TRIM_NOTE_CHARS,
  MAX_TRIM_QTY,
  suggestTrimFromLayout,
  TRIM_PRESETS,
  trimCatalogSkus,
  upsertTrimItem,
} from '../lib/trimCatalog'
import { DOOR_STYLES, FINISHES, type Finish, type HouseProject, type Layout, type TrimItem } from '../lib/types'
import type { BomRow } from '../lib/types'

interface Step4OrderProps {
  project: HouseProject
  layout: Layout
  orderScope: 'house' | 'room'
  onOrderScope: (scope: 'house' | 'room') => void
  onTrimChange: (roomId: string, trim: TrimItem[]) => void
  applianceRows: BomRow[]
  fixtureRows: BomRow[]
}

function FinishBadge({ finish }: { finish: Finish }) {
  return <span className="finish-badge">{finishCode(finish)}</span>
}

export function Step4Order({
  project,
  layout,
  orderScope,
  onOrderScope,
  onTrimChange,
  applianceRows,
  fixtureRows,
}: Step4OrderProps) {
  const [view, setView] = useState<'cards' | 'table'>('cards')
  const [pendingSuggest, setPendingSuggest] = useState<string | null>(null)
  const showHouseOrder = project.rooms.length > 1 && orderScope === 'house'
  const scope = showHouseOrder ? 'house' : 'room'
  const orderRows = useMemo(
    () => (scope === 'house' ? buildProjectOrder(project) : buildRoomOrder(layout)),
    [scope, project, layout],
  )
  const cards = useMemo(() => buildReviewCards(project, scope, layout), [project, scope, layout])
  const summary = useMemo(() => summarizeOrderByFinish(orderRows), [orderRows])
  const trimRooms = scope === 'house' ? project.rooms : [layout]

  const applySuggest = (room: Layout) => {
    onTrimChange(room.id, suggestTrimFromLayout(room))
    setPendingSuggest(null)
  }

  const requestSuggest = (room: Layout) => {
    if ((room.trim?.length ?? 0) > 0) {
      setPendingSuggest(room.id)
      return
    }
    applySuggest(room)
  }

  return (
    <div className="panel parts-panel" data-testid="parts-list">
      <div className="parts-head">
        <h2>{showHouseOrder ? 'Whole-House Order List (All Rooms)' : 'Ready-to-Order Highland SKU + Filler List'}</h2>
        <div className="choice-row">
          {project.rooms.length > 1 && (
            <>
              <button type="button" className={orderScope === 'house' ? 'active' : ''} onClick={() => onOrderScope('house')}>Whole House (Combined)</button>
              <button type="button" className={orderScope === 'room' ? 'active' : ''} onClick={() => onOrderScope('room')}>Current Room Only</button>
            </>
          )}
          <button type="button" className={view === 'cards' ? 'active' : ''} data-testid="view-cards" onClick={() => setView('cards')}>Review Cards</button>
          <button type="button" className={view === 'table' ? 'active' : ''} data-testid="view-table" onClick={() => setView('table')}>Flat Order Table</button>
          <button type="button" onClick={() => navigator.clipboard.writeText(orderListTsv(scope, project, layout))}>Copy for Material Order</button>
          <button type="button" onClick={() => {
            const exported = orderListCsv(scope, project, layout)
            downloadText(exported.filename, exported.csv, 'text/csv')
          }}>Download CSV</button>
          <button type="button" onClick={() => downloadText(`${project.name || 'highland'}-project.json`, exportProjectJson(project))}>Download Layout JSON</button>
        </div>
      </div>
      {project.rooms.length > 1 && (
        <ul className="room-summary" data-testid="room-summary">
          {project.rooms.map((room) => (
            <li key={room.id}>
              {room.name} · {room.finish}
              {upperFinishOf(room) !== room.finish ? ` / uppers ${upperFinishOf(room)}` : ''}
              {' · '}
              {roomCabinetCount(room)} {roomCabinetCount(room) === 1 ? 'cabinet' : 'cabinets'}
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        {showHouseOrder ? project.name : layout.name}
        {' · '}
        {DOOR_STYLES.find((style) => style.finish === (showHouseOrder ? project.defaultFinish : layout.finish))?.code}
        {' · '}
        {showHouseOrder ? project.defaultFinish : layout.finish}
        {!showHouseOrder && upperFinishOf(layout) !== layout.finish ? ` · uppers ${finishCode(upperFinishOf(layout))}` : ''}
      </p>
      {!showHouseOrder && layout.island?.enabled && (
        <p className="muted">Island {formatInches(layout.island.widthIn)} × {formatInches(layout.island.depthIn)} · {islandOrientationLabel(layout.island)}</p>
      )}

      <div className="portal-summary" data-testid="portal-summary">
        <h3>Consolidated Portal Summary by Finish</h3>
        <ul>
          {summary.map((row) => (
            <li key={row.finish}>{row.prefix} · {row.skuCount} SKU{row.skuCount === 1 ? '' : 's'} · {row.pieceCount} piece{row.pieceCount === 1 ? '' : 's'}</li>
          ))}
        </ul>
        <p className="muted">{projectBomToCsv(orderRows).split('\n').length - 1} order lines · portal-ready flat-pack SKUs</p>
      </div>

      {trimRooms.map((room) => (
        <TrimEditor
          key={room.id}
          room={room}
          pending={pendingSuggest === room.id}
          onChange={(trim) => onTrimChange(room.id, trim)}
          onSuggest={() => requestSuggest(room)}
          onConfirmSuggest={() => applySuggest(room)}
          onCancelSuggest={() => setPendingSuggest(null)}
        />
      ))}

      {view === 'cards' ? (
        <div className="review-cards" data-testid="review-cards">
          {cards.map((card) => (
            <article key={card.id} className="review-card">
              <h3>{card.roomName} · {card.title}</h3>
              {card.note ? <p className="muted">{card.note}</p> : null}
              {card.lines.length === 0 ? <p className="muted">No order lines</p> : (
                <ul>
                  {card.lines.map((line, index) => (
                    <li key={`${card.id}-${line.portalSku}-${index}`}>
                      <strong>{line.portalSku}</strong>
                      <span> × {line.qty}</span>
                      <FinishBadge finish={line.finish} />
                      <span className="muted"> {line.catalogSku} · {line.dimensions}</span>
                      {line.notes ? <em>{line.notes}</em> : null}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="table-wrap" data-testid="flat-order-table">
          <table>
            <thead>
              <tr>
                <th>Finish</th>
                <th>Portal SKU</th>
                <th>Catalog SKU</th>
                <th>Qty</th>
                <th>Category</th>
                <th>Description</th>
                <th>W × H × D</th>
                <th>Rooms</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {orderRows.map((row) => (
                <tr key={`${row.finish}-${row.portalSku}-${row.notes.join()}-${row.roomBreakdown}`}>
                  <td data-label="Finish">{row.finish}</td>
                  <td data-label="Portal SKU">{row.portalSku}</td>
                  <td data-label="Catalog SKU">{row.catalogSku}</td>
                  <td data-label="Qty">{row.qty}</td>
                  <td data-label="Category">{row.category}</td>
                  <td data-label="Description">{row.description}</td>
                  <td data-label="W × H × D">{row.widthIn ?? '—'} × {row.heightIn ?? '—'} × {row.depthIn ?? '—'}</td>
                  <td data-label="Rooms">{row.roomBreakdown}</td>
                  <td data-label="Notes">{row.notes.join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {applianceRows.length > 0 && (
        <div className="appliance-list">
          <h3>Appliances (not Highland SKUs)</h3>
          <ul>{applianceRows.map((row) => <li key={row.sku}>{row.sku} × {row.qty} · {row.description}</li>)}</ul>
        </div>
      )}
      {fixtureRows.length > 0 && (
        <div className="appliance-list">
          <h3>Bath fixtures (not Highland SKUs)</h3>
          <ul>{fixtureRows.map((row) => <li key={row.sku}>{row.sku} × {row.qty} · {row.description}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

function TrimEditor({
  room,
  pending,
  onChange,
  onSuggest,
  onConfirmSuggest,
  onCancelSuggest,
}: {
  room: Layout
  pending: boolean
  onChange: (trim: TrimItem[]) => void
  onSuggest: () => void
  onConfirmSuggest: () => void
  onCancelSuggest: () => void
}) {
  const trim = room.trim ?? []
  const [sku, setSku] = useState(TRIM_PRESETS[0].sku)
  const catalogSkus = trimCatalogSkus()

  const setQty = (id: string, qty: number) => {
    if (qty < 1) {
      onChange(trim.filter((item) => item.id !== id))
      return
    }
    onChange(trim.map((item) => (item.id === id ? { ...item, qty: Math.min(MAX_TRIM_QTY, qty) } : item)))
  }

  const addSku = (nextSku: string) => {
    onChange(upsertTrimItem(trim, {
      id: newId('trim'),
      sku: nextSku,
      qty: 1,
      finish: defaultTrimFinish(room, nextSku),
    }))
  }

  return (
    <section className="trim-editor" data-testid={`trim-editor-${room.id}`}>
      <div className="parts-head">
        <h3>Trim & Accessories · {room.name}</h3>
        <button type="button" onClick={onSuggest}>Suggest from layout</button>
      </div>
      {pending && (
        <div className="confirm-banner">
          <p>Replace the current trim on {room.name} with layout suggestions?</p>
          <div className="choice-row">
            <button type="button" className="primary" onClick={onConfirmSuggest}>Replace trim</button>
            <button type="button" onClick={onCancelSuggest}>Keep current trim</button>
          </div>
        </div>
      )}
      <div className="trim-presets">
        {TRIM_PRESETS.map((preset) => (
          <button key={preset.sku} type="button" disabled={trim.length >= MAX_TRIM_ITEMS} onClick={() => addSku(preset.sku)}>
            {preset.sku} · {preset.label}
          </button>
        ))}
      </div>
      <div className="trim-add">
        <select value={sku} onChange={(event) => setSku(event.target.value)} aria-label={`Add trim SKU for ${room.name}`}>
          {catalogSkus.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
        <button type="button" disabled={trim.length >= MAX_TRIM_ITEMS} onClick={() => addSku(sku)}>Add</button>
      </div>
      {trim.length === 0 ? <p className="muted">No trim or accessories on this room yet.</p> : (
        <ul className="trim-list">
          {trim.map((item) => (
            <li key={item.id}>
              <strong>{item.sku}</strong>
              <div className="trim-stepper">
                <button type="button" aria-label={`Decrease ${item.sku}`} onClick={() => setQty(item.id, item.qty - 1)}>−</button>
                <span>{item.qty}</span>
                <button type="button" aria-label={`Increase ${item.sku}`} onClick={() => setQty(item.id, item.qty + 1)}>+</button>
              </div>
              <select
                value={item.finish}
                aria-label={`Finish for ${item.sku}`}
                onChange={(event) => onChange(trim.map((row) => (row.id === item.id ? { ...row, finish: event.target.value as Finish } : row)))}
              >
                {FINISHES.map((finish) => <option key={finish} value={finish}>{finishCode(finish)} · {finish}</option>)}
              </select>
              <input
                value={item.note ?? ''}
                maxLength={MAX_TRIM_NOTE_CHARS}
                placeholder="Note"
                aria-label={`Note for ${item.sku}`}
                onChange={(event) => onChange(trim.map((row) => (row.id === item.id ? { ...row, note: event.target.value } : row)))}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
