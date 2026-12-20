import { useEffect, useMemo, useRef, useState } from 'react'
import { ElevationView } from './components/ElevationView'
import { InchField } from './components/InchField'
import { PlanView } from './components/PlanView'
import { applianceBom, bomToCsv, bomToTsv, buildBom, highlandOrderBom } from './lib/bom'
import { searchCatalog, skuDimsLabel } from './lib/catalog'
import { collectWarnings } from './lib/collisions'
import { fillerCapNotice, STANDARD_FILLER_SKUS } from './lib/fillers'
import { islandAsWall, largestGap, runMath } from './lib/geometry'
import { formatInches, parseInches } from './lib/inches'
import {
  addOpening,
  deleteItem,
  duplicateItem,
  fillRemainingGap,
  moveItem,
  placeCustomFiller,
  placeIslandFiller,
  placeSku,
  placeSkuOnIsland,
  placeStandardFiller,
  removeOpening,
  setCustomFillerWidth,
  setItemOffset,
  swapItemSku,
  switchUpperHeight,
  updateOpening,
} from './lib/layout'
import {
  addCustomWall,
  createLayoutFromPreset,
  removeWall,
  renameWall,
  ROOM_PRESETS,
  setIslandSize,
  setWallLength,
  toggleIsland,
} from './lib/rooms'
import { createSampleLShape } from './lib/sample'
import {
  deleteSavedLayout,
  autosaveLayout,
  downloadText,
  exportLayoutJson,
  importLayoutJson,
  listSavedLayouts,
  loadActiveLayout,
  loadLayout,
  saveLayout,
} from './lib/storage'
import { FINISHES, PICKER_TABS, type Finish, type Layout, type PickerTab, type RunKind, type Selection, type UpperHeight } from './lib/types'

type MobileTab = 'plan' | 'elevation' | 'catalog' | 'parts'

function mathLine(label: string, wallLen: number, used: number, remaining: number, over: boolean): string {
  if (over) return `${label}: Wall ${formatInches(wallLen)} | Used ${formatInches(used)} | OVER BY ${formatInches(Math.abs(remaining))}`
  return `${label}: Wall ${formatInches(wallLen)} | Used ${formatInches(used)} | Remaining ${formatInches(remaining)}`
}

export default function App() {
  const [layout, setLayout] = useState<Layout>(() => loadActiveLayout() ?? createSampleLShape())
  const [wallId, setWallId] = useState(layout.walls[0]?.id ?? '')
  const [selected, setSelected] = useState<Selection | null>(null)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<PickerTab | 'All'>('Base')
  const [mobileTab, setMobileTab] = useState<MobileTab>('plan')
  const [customFill, setCustomFill] = useState('1.5')
  const [saved, setSaved] = useState(listSavedLayouts())
  const [importError, setImportError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const islandSelected = wallId === 'island' && Boolean(layout.island?.enabled)
  const wall = islandSelected ? undefined : layout.walls.find((w) => w.id === wallId) ?? layout.walls[0]
  const islandWall = islandSelected && layout.island ? islandAsWall(layout.island) : null
  const hostId = islandSelected ? 'island' : wall?.id ?? ''
  const warnings = useMemo(() => collectWarnings(layout), [layout])
  const bom = useMemo(() => buildBom(layout), [layout])
  const orderBom = useMemo(() => highlandOrderBom(bom), [bom])
  const applianceRows = useMemo(() => applianceBom(bom), [bom])
  const catalog = useMemo(() => searchCatalog(query, tab), [query, tab])
  const selectedItem =
    (islandSelected ? layout.island?.items : wall?.items)?.find((i) => i.id === selected?.itemId) ?? null
  const mathWall = islandWall ?? wall
  const lowerMath = mathWall ? runMath(layout, mathWall, 'lower') : null
  const upperMath = wall ? runMath(layout, wall, 'upper') : null
  const lowerGap = mathWall ? largestGap(layout, mathWall, 'lower') : null
  const upperGap = wall ? largestGap(layout, wall, 'upper') : null
  const capNotice = fillerCapNotice(Math.max(lowerGap?.widthIn ?? 0, upperGap?.widthIn ?? 0))

  useEffect(() => {
    autosaveLayout(layout)
  }, [layout])

  const patch = (next: Layout) => setLayout(next)

  const applyPreset = (id: (typeof ROOM_PRESETS)[number]['id']) => {
    const next = createLayoutFromPreset(id)
    setLayout(next)
    setWallId(next.walls[0]?.id ?? '')
    setSelected(null)
  }

  const place = (sku: string) => {
    if (islandSelected) {
      patch(placeSkuOnIsland(layout, sku))
      return
    }
    if (!wall) return
    patch(placeSku(layout, wall.id, sku))
  }

  return (
    <div className="app">
      <header className="topbar no-print">
        <div>
          <p className="eyebrow">Highland Cabinetry · Shaker & Nano · June 2025</p>
          <h1>2D Cabinet Layout</h1>
        </div>
        <div className="top-actions">
          <label className="field compact">
            <span>Job name</span>
            <input value={layout.name} onChange={(e) => patch({ ...layout, name: e.target.value })} />
          </label>
          <label className="field compact">
            <span>Finish</span>
            <select value={layout.finish} onChange={(e) => patch({ ...layout, finish: e.target.value as Finish })}>
              {FINISHES.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => window.print()}>
            Print / PDF
          </button>
        </div>
      </header>

      <section className="panel no-print">
        <div className="preset-row">
          {ROOM_PRESETS.map((p) => (
            <button key={p.id} type="button" className={layout.preset === p.id ? 'active' : ''} onClick={() => applyPreset(p.id)}>
              {p.label}
            </button>
          ))}
          <button
            type="button"
            className={layout.name === 'Sample L-Shape Kitchen' ? 'active' : ''}
            onClick={() => { const next = createSampleLShape(); setLayout(next); setWallId(next.walls[0].id); setSelected(null) }}
          >
            Sample L-Shape Kitchen
          </button>
        </div>
        <div className="room-grid">
          <InchField label='Ceiling' value={layout.room.ceilingHeightIn} onChange={(v) => patch({ ...layout, room: { ...layout.room, ceilingHeightIn: v } })} />
          <InchField label='Counter' value={layout.room.counterHeightIn} onChange={(v) => patch({ ...layout, room: { ...layout.room, counterHeightIn: v, baseHeightIn: v - layout.room.topThicknessIn } })} />
          <InchField label='Backsplash' value={layout.room.backsplashGapIn} onChange={(v) => patch({ ...layout, room: { ...layout.room, backsplashGapIn: v } })} />
          <label className="field">
            <span>Upper height</span>
            <select
              value={layout.room.upperHeightIn}
              onChange={(e) => patch(switchUpperHeight(layout, Number(e.target.value) as UpperHeight))}
            >
              <option value={42}>42" (flush to 8 ft)</option>
              <option value={36}>36"</option>
              <option value={30}>30"</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(layout.island?.enabled)}
              onChange={(e) => patch(toggleIsland(layout, e.target.checked))}
            />
            Island
          </label>
        </div>
      </section>

      <section className="panel no-print">
        <div className="wall-row">
          {layout.walls.map((w) => (
            <button key={w.id} type="button" className={!islandSelected && w.id === wall?.id ? 'active' : ''} onClick={() => setWallId(w.id)}>
              {w.name}
            </button>
          ))}
          {layout.island?.enabled && (
            <button type="button" className={islandSelected ? 'active' : ''} onClick={() => setWallId('island')}>
              Island
            </button>
          )}
          <button type="button" onClick={() => patch(addCustomWall(layout))}>
            Add wall
          </button>
          {wall && layout.walls.length > 1 && (
            <button type="button" onClick={() => patch(removeWall(layout, wall.id))}>
              Remove wall
            </button>
          )}
        </div>
        {islandSelected && layout.island && (
          <div className="room-grid">
            <InchField
              label="Island width"
              value={layout.island.widthIn}
              min={24}
              onChange={(v) => patch(setIslandSize(layout, v, layout.island!.depthIn))}
            />
            <InchField
              label="Island depth"
              value={layout.island.depthIn}
              min={24}
              onChange={(v) => patch(setIslandSize(layout, layout.island!.widthIn, v))}
            />
          </div>
        )}
        {wall && (
          <div className="room-grid">
            <label className="field">
              <span>Wall name</span>
              <input value={wall.name} onChange={(e) => patch(renameWall(layout, wall.id, e.target.value))} />
            </label>
            <InchField label="Wall length" value={wall.lengthIn} onChange={(v) => patch(setWallLength(layout, wall.id, v))} min={12} />
            <button
              type="button"
              onClick={() =>
                patch(addOpening(layout, wall.id, { kind: 'window', offsetIn: 24, widthIn: 36, heightIn: 36, sillIn: 42 }))
              }
            >
              Add window
            </button>
            <button
              type="button"
              onClick={() => patch(addOpening(layout, wall.id, { kind: 'door', offsetIn: 12, widthIn: 32, heightIn: 80, sillIn: 0 }))}
            >
              Add door
            </button>
          </div>
        )}
        {wall?.openings.map((op) => (
          <div key={op.id} className="opening-row">
            <strong>{op.kind === 'window' ? 'Window' : 'Door'}</strong>
            <InchField label="Left" value={op.offsetIn} onChange={(v) => patch(updateOpening(layout, wall.id, op.id, { offsetIn: v }))} />
            <InchField label="Width" value={op.widthIn} onChange={(v) => patch(updateOpening(layout, wall.id, op.id, { widthIn: v }))} />
            <InchField label="Height" value={op.heightIn} onChange={(v) => patch(updateOpening(layout, wall.id, op.id, { heightIn: v }))} />
            {op.kind === 'window' && (
              <InchField label="Sill" value={op.sillIn} onChange={(v) => patch(updateOpening(layout, wall.id, op.id, { sillIn: v }))} />
            )}
            <button type="button" onClick={() => patch(removeOpening(layout, wall.id, op.id))}>
              Remove
            </button>
          </div>
        ))}
      </section>

      {mathWall && lowerMath && (
        <section className="mathbar no-print" data-testid="filler-math">
          <div className={lowerMath.over ? 'over' : ''}>{mathLine(islandSelected ? 'Island' : 'Lower/Tall', lowerMath.wallLengthIn, lowerMath.usedIn, lowerMath.remainingIn, lowerMath.over)}</div>
          {upperMath && (
            <div className={upperMath.over ? 'over' : ''}>{mathLine('Upper/Tall', upperMath.wallLengthIn, upperMath.usedIn, upperMath.remainingIn, upperMath.over)}</div>
          )}
          <div className="math-actions">
            <button
              type="button"
              onClick={() => {
                if (islandSelected) {
                  const gap = lowerGap?.widthIn ?? 0
                  if (gap >= 0.5) patch(placeIslandFiller(layout, Math.min(gap, 6)))
                  return
                }
                if (wall) patch(fillRemainingGap(layout, wall.id, 'lower'))
              }}
            >
              Fill remaining gap · lower
            </button>
            {wall && (
              <button type="button" onClick={() => patch(fillRemainingGap(layout, wall.id, 'upper'))}>
                Fill remaining gap · upper
              </button>
            )}
          </div>
          {capNotice && <p className="cap-note">{capNotice}</p>}
        </section>
      )}

      <nav className="mobile-tabs no-print">
        {(['plan', 'elevation', 'catalog', 'parts'] as MobileTab[]).map((id) => (
          <button key={id} type="button" className={mobileTab === id ? 'active' : ''} onClick={() => setMobileTab(id)}>
            {id}
          </button>
        ))}
      </nav>

      {selectedItem && hostId && (
        <section className="panel inspector no-print">
          <h2>
            Selected · {selectedItem.sku} · {formatInches(selectedItem.widthIn)}
          </h2>
          <div className="room-grid">
            <button type="button" onClick={() => patch(moveItem(layout, hostId, selectedItem.id, -1))}>
              Move left 1"
            </button>
            <button type="button" onClick={() => patch(moveItem(layout, hostId, selectedItem.id, 1))}>
              Move right 1"
            </button>
            <InchField label="Offset" value={selectedItem.offsetIn} onChange={(v) => patch(setItemOffset(layout, hostId, selectedItem.id, v))} />
            {(selectedItem.stockSku || selectedItem.sku.startsWith('CUT-')) && (
              <InchField
                label="Filler width"
                value={selectedItem.cutWidthIn ?? selectedItem.widthIn}
                min={0.5}
                max={6}
                onChange={(v) => patch(setCustomFillerWidth(layout, hostId, selectedItem.id, v))}
              />
            )}
            <label className="field">
              <span>Swap SKU</span>
              <input
                placeholder="e.g. B30"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const sku = (e.target as HTMLInputElement).value.trim()
                    if (sku) patch(swapItemSku(layout, hostId, selectedItem.id, sku))
                  }
                }}
              />
            </label>
            {!islandSelected && (
              <button type="button" onClick={() => patch(duplicateItem(layout, hostId, selectedItem.id))}>
                Duplicate
              </button>
            )}
            <button type="button" onClick={() => { patch(deleteItem(layout, hostId, selectedItem.id)); setSelected(null) }}>
              Delete
            </button>
          </div>
        </section>
      )}

      <section className={`views mobile-${mobileTab}`}>
        <div className="view-card plan-card">
          <h2>Top-Down Plan</h2>
          <PlanView
            layout={layout}
            selected={selected}
            selectedWallId={hostId}
            onSelectWall={setWallId}
            onSelectItem={setSelected}
          />
        </div>
        <div className="view-card elev-card">
          <h2>Front Elevation · {islandWall?.name ?? wall?.name}</h2>
          {(islandWall ?? wall) && (
            <ElevationView layout={layout} wall={(islandWall ?? wall)!} selected={selected} onSelectItem={setSelected} />
          )}
        </div>
      </section>

      <section className={`workgrid mobile-${mobileTab}`}>
        <div className="panel catalog-panel no-print">
          <h2>Catalog</h2>
          <input className="search" placeholder="Search SKU or keyword" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="tabs">
            <button type="button" className={tab === 'All' ? 'active' : ''} onClick={() => setTab('All')}>
              All
            </button>
            {PICKER_TABS.map((t) => (
              <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="sku-list">
            {catalog.map((item) => (
              <button key={item.code} type="button" className="sku-row" onClick={() => place(item.code)} disabled={item.placement === 'none'}>
                <strong>{item.code}</strong>
                <span>{item.description}</span>
                <em>{skuDimsLabel(item)}</em>
              </button>
            ))}
          </div>
        </div>

        <div className="panel no-print">
          <h2>Fillers & selection</h2>
          <div className="filler-grid">
            {STANDARD_FILLER_SKUS.map((sku) => (
              <button
                key={sku}
                type="button"
                onClick={() => {
                  if (islandSelected) {
                    if (!sku.startsWith('WF')) patch(placeIslandFiller(layout, 0, sku))
                    return
                  }
                  if (!wall) return
                  const run: RunKind = sku.startsWith('WF') ? 'upper' : 'lower'
                  patch(placeStandardFiller(layout, wall.id, sku, run))
                }}
              >
                {sku}
              </button>
            ))}
          </div>
          <div className="room-grid">
            <label className="field">
              <span>Custom cut-down 0.5"–6"</span>
              <input value={customFill} onChange={(e) => setCustomFill(e.target.value)} />
            </label>
            <button
              type="button"
              onClick={() => {
                const n = parseInches(customFill)
                if (n == null) return
                if (islandSelected) {
                  patch(placeIslandFiller(layout, n))
                  return
                }
                if (!wall) return
                patch(placeCustomFiller(layout, wall.id, n, 'lower'))
              }}
            >
              Add lower cut filler
            </button>
            <button
              type="button"
              onClick={() => {
                if (!wall) return
                const n = parseInches(customFill)
                if (n == null) return
                patch(placeCustomFiller(layout, wall.id, n, 'upper'))
              }}
            >
              Add upper cut filler
            </button>
          </div>
          {warnings.length > 0 && (
            <ul className="warnings">
              {warnings.map((w) => (
                <li key={w.id} className={w.severity}>
                  {w.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className={`panel parts-panel mobile-${mobileTab}`} data-testid="parts-list">
        <div className="parts-head">
          <h2>Ready-to-Order Parts List</h2>
          <div className="no-print">
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(bomToTsv(orderBom))}
            >
              Copy Table
            </button>
            <button type="button" onClick={() => downloadText(`${layout.name || 'highland'}-bom.csv`, bomToCsv(orderBom), 'text/csv')}>
              Download CSV
            </button>
          </div>
        </div>
        <p className="muted">
          {layout.name} · {layout.finish} · uppers {formatInches(layout.room.upperHeightIn)}
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Qty</th>
                <th>Category</th>
                <th>Description</th>
                <th>W × H × D</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {orderBom.map((row) => (
                <tr key={`${row.sku}-${row.notes.join()}`}>
                  <td>{row.sku}</td>
                  <td>{row.qty}</td>
                  <td>{row.category}</td>
                  <td>{row.description}</td>
                  <td>
                    {row.widthIn ?? '—'} × {row.heightIn ?? '—'} × {row.depthIn ?? '—'}
                  </td>
                  <td>{row.notes.join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {applianceRows.length > 0 && (
          <div className="appliance-list">
            <h3>Appliances (not Highland SKUs)</h3>
            <ul>
              {applianceRows.map((row) => (
                <li key={row.sku}>
                  {row.sku} × {row.qty} · {row.description}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel no-print">
        <h2>Save / Load</h2>
        <div className="room-grid">
          <button type="button" onClick={() => { saveLayout(layout); setSaved(listSavedLayouts()) }}>
            Save layout
          </button>
          <button type="button" onClick={() => downloadText(`${layout.name || 'layout'}.json`, exportLayoutJson(layout))}>
            Export JSON
          </button>
          <button type="button" onClick={() => fileRef.current?.click()}>
            Import JSON
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const input = e.target
              const file = input.files?.[0]
              input.value = ''
              if (!file) return
              try {
                const text = await file.text()
                const next = importLayoutJson(text)
                setLayout(next)
                setWallId(next.walls[0]?.id ?? '')
                setImportError('')
              } catch {
                setImportError('Could not import that file. Use a Highland layout JSON export.')
              }
            }}
          />
        </div>
        {importError && <p className="import-error" role="alert">{importError}</p>}
        <ul className="saved-list">
          {saved.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => {
                  const loaded = loadLayout(row.id)
                  if (loaded) {
                    setLayout(loaded)
                    setWallId(loaded.walls[0]?.id ?? '')
                  }
                }}
              >
                {row.name}
              </button>
              <button type="button" onClick={() => { deleteSavedLayout(row.id); setSaved(listSavedLayouts()) }}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="print-sheet">
        <h1>{layout.name}</h1>
        <p>
          {layout.finish} · Ceiling {formatInches(layout.room.ceilingHeightIn)} · Counter {formatInches(layout.room.counterHeightIn)} · Uppers{' '}
          {formatInches(layout.room.upperHeightIn)}
        </p>
        <h2>Top-Down Plan</h2>
        <PlanView layout={layout} selected={null} selectedWallId="" onSelectWall={() => undefined} onSelectItem={() => undefined} />
        {layout.walls.map((w) => (
          <div key={w.id}>
            <h2>{w.name} Elevation</h2>
            <ElevationView layout={layout} wall={w} selected={null} onSelectItem={() => undefined} />
          </div>
        ))}
        <h2>Parts & filler cut list</h2>
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Qty</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {orderBom.map((row) => (
              <tr key={`p-${row.sku}-${row.notes.join()}`}>
                <td>{row.sku}</td>
                <td>{row.qty}</td>
                <td>{row.notes.join('; ') || row.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
