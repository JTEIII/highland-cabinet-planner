import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, strToU8 } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { darrylSchemaExample, decodeDarrylLayout, encodeDarrylLayout } from '../darryl'
import { createLayoutFromPreset, toggleIsland } from '../rooms'
import { createSampleLShape } from '../sample'
import {
  buildShareUrl,
  decodeLayoutFromUrlOrToken,
  decodeProjectFromUrlOrToken,
  encodeLayoutToHash,
  MAX_SHARE_INFLATED_BYTES,
  MAX_SHARE_TOKEN_CHARS,
} from '../shareLink'
import {
  clearPreLinkBackup,
  loadPreLinkBackup,
  rememberPreLinkBackup,
} from '../storage'
import type { Layout, PlacedItem } from '../types'
import { validateLayout } from '../validateLayout'

function item(partial: Omit<PlacedItem, 'id'>): PlacedItem {
  return { ...partial, id: `item-${partial.sku}-${partial.offsetIn}` }
}

function sampleUKitchen(): Layout {
  const base = createLayoutFromPreset('u-shape', 'Sample U-Shape Kitchen')
  const walls = base.walls.map((wall) => {
    if (wall.role === 'west') {
      return {
        ...wall,
        items: [
          item({ sku: 'B24', run: 'lower', offsetIn: 36, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'DW24', run: 'lower', offsetIn: 60, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'B18', run: 'lower', offsetIn: 84, widthIn: 18, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'W2442', run: 'upper', offsetIn: 36, widthIn: 24, heightIn: 42, depthIn: 12 }),
          item({ sku: 'W2442', run: 'upper', offsetIn: 60, widthIn: 24, heightIn: 42, depthIn: 12 }),
        ],
      }
    }
    if (wall.role === 'north') {
      return {
        ...wall,
        items: [
          item({ sku: 'BLS36', run: 'lower', offsetIn: 0, widthIn: 36, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'SB36', run: 'lower', offsetIn: 36, widthIn: 36, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'RANGE30', run: 'lower', offsetIn: 72, widthIn: 30, heightIn: 36, depthIn: 26 }),
          item({ sku: 'B18', run: 'lower', offsetIn: 102, widthIn: 18, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'BLS36', run: 'lower', offsetIn: 108, widthIn: 36, heightIn: 34.5, depthIn: 24 }),
          item({ sku: 'WDC2442', run: 'upper', offsetIn: 0, widthIn: 24, heightIn: 42, depthIn: 12 }),
          item({ sku: 'W2442', run: 'upper', offsetIn: 36, widthIn: 24, heightIn: 42, depthIn: 12 }),
          item({ sku: 'OTR30', run: 'upper', offsetIn: 72, widthIn: 30, heightIn: 17, depthIn: 16 }),
          item({ sku: 'W2442', run: 'upper', offsetIn: 102, widthIn: 24, heightIn: 42, depthIn: 12 }),
          item({ sku: 'WDC2442', run: 'upper', offsetIn: 120, widthIn: 24, heightIn: 42, depthIn: 12 }),
        ],
        openings: [{ id: 'open-1', kind: 'window' as const, offsetIn: 54, widthIn: 30, heightIn: 36, sillIn: 42 }],
      }
    }
    return {
      ...wall,
      items: [
        item({ sku: 'B30', run: 'lower', offsetIn: 36, widthIn: 30, heightIn: 34.5, depthIn: 24 }),
        item({ sku: 'B24', run: 'lower', offsetIn: 66, widthIn: 24, heightIn: 34.5, depthIn: 24 }),
        item({ sku: 'W3042', run: 'upper', offsetIn: 36, widthIn: 30, heightIn: 42, depthIn: 12 }),
        item({ sku: 'W2442', run: 'upper', offsetIn: 66, widthIn: 24, heightIn: 42, depthIn: 12 }),
      ],
    }
  })
  return { ...base, walls }
}

function encodeWire(wire: unknown): string {
  const compressed = deflateSync(strToU8(JSON.stringify(wire)), { level: 9 })
  return `v1.${Buffer.from(compressed).toString('base64url')}`
}

function snapshot(layout: Layout) {
  return {
    name: layout.name,
    finish: layout.finish,
    preset: layout.preset,
    room: layout.room,
    walls: layout.walls.map((wall) => ({
      name: wall.name,
      lengthIn: wall.lengthIn,
      role: wall.role,
      items: wall.items.map((row) => ({
        sku: row.sku,
        run: row.run,
        offsetIn: row.offsetIn,
        widthIn: row.widthIn,
        heightIn: row.heightIn,
        depthIn: row.depthIn,
        cutWidthIn: row.cutWidthIn,
        stockSku: row.stockSku,
      })),
      openings: wall.openings.map((row) => ({
        kind: row.kind,
        offsetIn: row.offsetIn,
        widthIn: row.widthIn,
        heightIn: row.heightIn,
        sillIn: row.sillIn,
      })),
    })),
    island: layout.island,
  }
}

describe('share link codec', () => {
  it('round-trips the sample L kitchen through a hash, URL, and raw token', () => {
    const layout = createSampleLShape()
    const hash = encodeLayoutToHash(layout)
    expect(hash.startsWith('#layout=v1.')).toBe(true)
    const url = buildShareUrl(layout, 'https://jteiii.github.io/highland-cabinet-planner/')
    expect(url.startsWith('https://jteiii.github.io/highland-cabinet-planner/#layout=v1.')).toBe(true)

    for (const input of [hash, url, hash.slice('#layout='.length)]) {
      const decoded = decodeLayoutFromUrlOrToken(input)
      expect(decoded.ok).toBe(true)
      if (!decoded.ok) return
      expect(snapshot(decoded.layout)).toEqual(snapshot(layout))
    }
  })

  it('keeps full L and U kitchen share URLs under 2000 characters', () => {
    const lUrl = buildShareUrl(createSampleLShape())
    const uUrl = buildShareUrl(sampleUKitchen())
    expect(lUrl.length).toBeLessThan(2000)
    expect(uUrl.length).toBeLessThan(2000)
  })

  it('rejects corrupt tokens and unsupported versions without throwing', () => {
    expect(decodeLayoutFromUrlOrToken('').ok).toBe(false)
    expect(decodeLayoutFromUrlOrToken('#layout=v1.%%%not-base64%%%').ok).toBe(false)
    expect(decodeLayoutFromUrlOrToken('#layout=v1.abcd').ok).toBe(false)
    expect(decodeLayoutFromUrlOrToken('#layout=v9.abcd').ok).toBe(false)
    const corrupt = decodeLayoutFromUrlOrToken('https://example.test/app/#layout=v1.not-a-real-token')
    expect(corrupt.ok).toBe(false)
    if (!corrupt.ok) expect(corrupt.error.message.length).toBeGreaterThan(0)
  })

  it('rejects unknown SKUs and broken dimensions', () => {
    const layout = createSampleLShape()
    const badSku = {
      ...layout,
      walls: layout.walls.map((wall, index) =>
        index === 0 ? { ...wall, items: [{ ...wall.items[0], sku: 'FAKE99' }] } : wall,
      ),
    }
    expect(() => encodeLayoutToHash(badSku)).toThrow(/Unknown SKU/)

    const hash = encodeLayoutToHash(layout)
    const decoded = decodeLayoutFromUrlOrToken(hash)
    expect(decoded.ok).toBe(true)

    const broken = {
      ...layout,
      walls: layout.walls.map((wall, index) => (index === 0 ? { ...wall, lengthIn: -12 } : wall)),
    }
    expect(() => encodeLayoutToHash(broken)).toThrow(/Wall length/)
  })

  it('rejects oversized tokens before decoding', () => {
    const token = `v1.${'A'.repeat(MAX_SHARE_TOKEN_CHARS)}`
    expect(token.length).toBeGreaterThan(MAX_SHARE_TOKEN_CHARS)
    const decoded = decodeLayoutFromUrlOrToken(token)
    expect(decoded.ok).toBe(false)
    if (!decoded.ok) expect(decoded.error.code).toBe('LIMIT_EXCEEDED')
  })

  it('rejects deflate bombs and payloads that inflate past 128 KB', () => {
    const bomb = deflateSync(new Uint8Array(MAX_SHARE_INFLATED_BYTES + 64_000), { level: 9 })
    const token = `v1.${Buffer.from(bomb).toString('base64url')}`
    expect(token.length).toBeLessThan(MAX_SHARE_TOKEN_CHARS)
    const decoded = decodeLayoutFromUrlOrToken(token)
    expect(decoded.ok).toBe(false)
    if (!decoded.ok) {
      expect(decoded.error.code).toBe('LIMIT_EXCEEDED')
      expect(decoded.error.message).toMatch(/128|131072|Decompressed/)
    }
  })

  it('rejects more than 200 placed items, negative offsets, and walls longer than 600 inches', () => {
    const tooManyItems = {
      v: 1,
      i: 'layout-many',
      n: 'Too many',
      f: 'Shaker White',
      p: 'single-wall',
      r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
      w: [[
        'Wall A',
        120,
        'north',
        Array.from({ length: 201 }, (_, index) => ['B12', 0, index * 0.1, 12, 34.5, 24]),
        [],
      ]],
      s: null,
    }
    const many = decodeLayoutFromUrlOrToken(encodeWire(tooManyItems))
    expect(many.ok).toBe(false)
    if (!many.ok) expect(many.error.message).toMatch(/200/)

    const negative = {
      ...tooManyItems,
      w: [['Wall A', 120, 'north', [['B24', 0, -1, 24, 34.5, 24]], []]],
    }
    const negativeDecoded = decodeLayoutFromUrlOrToken(encodeWire(negative))
    expect(negativeDecoded.ok).toBe(false)
    if (!negativeDecoded.ok) expect(negativeDecoded.error.message).toMatch(/offset/i)

    const longWall = {
      ...tooManyItems,
      w: [['Wall A', 601, 'north', [['B24', 0, 0, 24, 34.5, 24]], []]],
    }
    const longDecoded = decodeLayoutFromUrlOrToken(encodeWire(longWall))
    expect(longDecoded.ok).toBe(false)
    if (!longDecoded.ok) expect(longDecoded.error.message).toMatch(/600|Wall length/)
  })

  it('rejects negative and absurd island coordinates in validation and share decode', () => {
    let layout = toggleIsland(createLayoutFromPreset('kitchen-island'), true)
    layout = { ...layout, island: { ...layout.island!, xIn: -4, yIn: 48 } }
    const negative = validateLayout(layout)
    expect(negative.ok).toBe(false)
    if (!negative.ok) expect(negative.issues.some((issue) => issue.message.includes('Island x'))).toBe(true)

    layout = { ...layout, island: { ...layout.island!, xIn: 48, yIn: 1e9 } }
    const huge = validateLayout(layout)
    expect(huge.ok).toBe(false)
    if (!huge.ok) expect(huge.issues.some((issue) => issue.message.includes('Island y'))).toBe(true)

    const negativeWire = {
      v: 1,
      i: 'layout-neg-island',
      n: 'Negative island',
      f: 'Shaker White',
      p: 'kitchen-island',
      r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
      w: [['Wall A', 144, 'north', [], []], ['Wall B', 120, 'west', [], []]],
      s: ['Island', -1, 72, 72, 36, [], 1],
    }
    const negativeDecoded = decodeLayoutFromUrlOrToken(encodeWire(negativeWire))
    expect(negativeDecoded.ok).toBe(false)
    if (!negativeDecoded.ok) expect(negativeDecoded.error.message).toMatch(/Island x|Island y|0 and 2000/)

    const hugeWire = {
      ...negativeWire,
      s: ['Island', 48, 1e9, 72, 36, [], 1],
    }
    const hugeDecoded = decodeLayoutFromUrlOrToken(encodeWire(hugeWire))
    expect(hugeDecoded.ok).toBe(false)
    if (!hugeDecoded.ok) expect(hugeDecoded.error.message).toMatch(/Island x|Island y|0 and 2000/)
  })
})

describe('pre-link backup', () => {
  const memory = new Map<string, string>()

  beforeEach(() => {
    memory.clear()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => { memory.set(key, value) },
        removeItem: (key: string) => { memory.delete(key) },
      },
    })
  })

  afterEach(() => {
    clearPreLinkBackup()
  })

  it('saves non-empty local work once and keeps that backup when the same link reloads', () => {
    const original = createSampleLShape()
    original.name = 'Unsaved local kitchen'
    const linked = createSampleLShape()
    linked.name = 'Linked kitchen'

    expect(rememberPreLinkBackup(createLayoutFromPreset('single-wall'))).toBeNull()
    expect(loadPreLinkBackup()).toBeNull()

    const first = rememberPreLinkBackup(original)
    expect(first?.name).toBe('Unsaved local kitchen')

    const reloaded = rememberPreLinkBackup(linked)
    expect(reloaded?.name).toBe('Unsaved local kitchen')
    expect(loadPreLinkBackup()?.name).toBe('Unsaved local kitchen')
  })
})

describe('Darryl CLI', () => {
  it('encodes the schema example with no blocking errors', () => {
    const encoded = encodeDarrylLayout(darrylSchemaExample())
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    expect(encoded.urlLength).toBe(encoded.url.length)
  })

  it('encodes and decodes a layout through the CLI and library helpers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'darryl-'))
    const layoutPath = join(dir, 'layout.json')
    const outPath = join(dir, 'decoded.json')
    const layout = createSampleLShape()
    writeFileSync(layoutPath, JSON.stringify(layout, null, 2))

    const encoded = encodeDarrylLayout(layout)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    expect(encoded.urlLength).toBe(encoded.url.length)
    expect(encoded.skuCount).toBeGreaterThan(0)
    expect(encoded.applianceCount).toBeGreaterThan(0)

    const decoded = decodeDarrylLayout(encoded.url)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.projectName).toBe(layout.name)
    expect(snapshot(decoded.layout)).toEqual(snapshot(layout))

    const encodeCli = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'encode', layoutPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })
    expect(encodeCli.status).toBe(0)
    const encodeJson = JSON.parse(encodeCli.stdout) as { ok: boolean; url: string; urlLength: number }
    expect(encodeJson.ok).toBe(true)
    expect(encodeJson.urlLength).toBeLessThan(2000)

    const decodeCli = spawnSync(
      'npx',
      ['tsx', 'scripts/darryl-layout.ts', 'decode', encodeJson.url, '--out', outPath],
      { cwd: process.cwd(), encoding: 'utf8' },
    )
    expect(decodeCli.status).toBe(0)
    const decodeJson = JSON.parse(decodeCli.stdout) as { ok: boolean; projectName: string }
    expect(decodeJson.ok).toBe(true)
    expect(decodeJson.projectName).toBe(layout.name)
    const written = JSON.parse(readFileSync(outPath, 'utf8')) as Layout
    expect(snapshot(written)).toEqual(snapshot(layout))
  })

  it('exits non-zero when encode sees an unknown SKU', () => {
    const dir = mkdtempSync(join(tmpdir(), 'darryl-bad-'))
    const layoutPath = join(dir, 'bad.json')
    const layout = createSampleLShape()
    layout.walls[0].items[0].sku = 'FAKE99'
    writeFileSync(layoutPath, JSON.stringify(layout))
    const result = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'encode', layoutPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })
    expect(result.status).not.toBe(0)
    const payload = JSON.parse(result.stdout) as { ok: boolean; error: string }
    expect(payload.ok).toBe(false)
    expect(payload.error).toMatch(/Unknown SKU|FAKE99/)
  })

  it('returns JSON errors for a bad --out path and a non-http --base-url', () => {
    const dir = mkdtempSync(join(tmpdir(), 'darryl-out-'))
    const layoutPath = join(dir, 'layout.json')
    writeFileSync(layoutPath, JSON.stringify(createSampleLShape(), null, 2))
    const encoded = spawnSync('npx', ['tsx', 'scripts/darryl-layout.ts', 'encode', layoutPath], {
      cwd: process.cwd(),
      encoding: 'utf8',
    })
    const encodeJson = JSON.parse(encoded.stdout) as { url: string }

    const badOut = spawnSync(
      'npx',
      ['tsx', 'scripts/darryl-layout.ts', 'decode', encodeJson.url, '--out', join(dir, 'missing', 'out.json')],
      { cwd: process.cwd(), encoding: 'utf8' },
    )
    expect(badOut.status).not.toBe(0)
    expect(badOut.stderr).not.toMatch(/Error:|ENOENT/)
    const outPayload = JSON.parse(badOut.stdout) as { ok: boolean; error: string }
    expect(outPayload.ok).toBe(false)
    expect(outPayload.error).toMatch(/Could not write/)

    const badBase = spawnSync(
      'npx',
      ['tsx', 'scripts/darryl-layout.ts', 'encode', layoutPath, '--base-url', 'javascript:alert(1)'],
      { cwd: process.cwd(), encoding: 'utf8' },
    )
    expect(badBase.status).not.toBe(0)
    const basePayload = JSON.parse(badBase.stdout) as { ok: boolean; error: string }
    expect(basePayload.ok).toBe(false)
    expect(basePayload.error).toMatch(/http/)
  })
})

describe('v2 share-link validation', () => {
  const roomWire = {
    v: 1,
    i: 'room-shared',
    n: 'Kitchen',
    f: 'Shaker White',
    p: 'custom',
    r: [96, 36, 34.5, 1.5, 18, 42, 4.5],
    w: [['Wall A', 120, 'north', [], []]],
    s: null,
  }

  function encodeWire(wire: unknown): string {
    return `v2.${Buffer.from(deflateSync(strToU8(JSON.stringify(wire)), { level: 9 })).toString('base64url')}`
  }

  it('rejects duplicate room ids on v2 decode', () => {
    const decoded = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-dup',
      n: 'Example House',
      f: 'Shaker White',
      a: 'room-shared',
      rooms: [roomWire, { ...roomWire, n: 'Laundry Room' }],
    }))
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.error.message).toMatch(/duplicate room ids/)
  })

  it('rejects oversized project, room, wall, and item strings on v2 decode', () => {
    const longName = 'N'.repeat(121)
    const oversizedProject = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-long',
      n: longName,
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{ ...roomWire, i: 'room-1' }],
    }))
    expect(oversizedProject.ok).toBe(false)

    const oversizedRoom = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-room-long',
      n: 'Example House',
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{ ...roomWire, i: 'room-1', n: longName }],
    }))
    expect(oversizedRoom.ok).toBe(false)

    const oversizedWall = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-wall-long',
      n: 'Example House',
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{ ...roomWire, i: 'room-1', w: [[longName, 120, 'north', [], []]] }],
    }))
    expect(oversizedWall.ok).toBe(false)

    const oversizedLabel = decodeProjectFromUrlOrToken(encodeWire({
      v: 2,
      i: 'project-label-long',
      n: 'Example House',
      f: 'Shaker White',
      a: 'room-1',
      rooms: [{
        ...roomWire,
        i: 'room-1',
        w: [['Wall A', 120, 'north', [['B30', 0, 0, 30, 34.5, 24, { l: longName }]], []]],
      }],
    }))
    expect(oversizedLabel.ok).toBe(false)
    if (oversizedLabel.ok) return
    expect(oversizedLabel.error.message).toMatch(/cannot exceed 120 characters/)
  })
})
