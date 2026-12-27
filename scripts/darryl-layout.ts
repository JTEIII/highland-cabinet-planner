import { readFileSync, writeFileSync } from 'node:fs'
import { darrylSchemaExample, darrylSchemaNotes, decodeDarrylLayout, encodeDarrylLayout } from '../src/lib/darryl.ts'
import { DEFAULT_SHARE_BASE_URL } from '../src/lib/shareLink.ts'

function usage(): never {
  console.error(`Usage:
  npm run --silent darryl -- encode <layout.json> [--base-url <url>]
  npm run --silent darryl -- decode <url-or-token> [--out <file.json>]
  npm run --silent darryl -- schema`)
  process.exit(1)
}

function flagValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  if (index < 0) return undefined
  return args[index + 1]
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

function fail(error: string): never {
  printJson({ ok: false, error })
  process.exit(1)
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const args = process.argv.slice(2)
const command = args[0]

if (command === 'schema') {
  printJson({
    ...darrylSchemaExample(),
    _schema: darrylSchemaNotes(),
  })
  process.exit(0)
}

if (command === 'encode') {
  const file = args[1]
  if (!file || file.startsWith('--')) usage()
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`Could not read layout JSON: ${error instanceof Error ? error.message : 'unknown error'}`)
  }
  const baseUrlFlag = flagValue(args, '--base-url')
  if (args.includes('--base-url')) {
    if (!baseUrlFlag || baseUrlFlag.startsWith('--')) fail('Missing --base-url value')
    if (!isHttpUrl(baseUrlFlag)) fail('--base-url must be an http:// or https:// URL')
  }
  const result = encodeDarrylLayout(parsed, baseUrlFlag ?? DEFAULT_SHARE_BASE_URL)
  printJson(result)
  process.exit(result.ok ? 0 : 1)
}

if (command === 'decode') {
  const input = args[1]
  if (!input || input.startsWith('--')) usage()
  const result = decodeDarrylLayout(input)
  if (!result.ok) {
    printJson(result)
    process.exit(1)
  }
  const out = flagValue(args, '--out')
  if (args.includes('--out')) {
    if (!out || out.startsWith('--')) fail('Missing --out value')
    try {
      const payload = result.version === 2 && result.project ? result.project : result.layout
      writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`)
    } catch (error) {
      fail(`Could not write layout JSON: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  }
  printJson({
    ok: result.ok,
    projectName: result.projectName,
    roomType: result.roomType,
    shape: result.shape,
    walls: result.walls,
    warnings: result.warnings,
    partsList: result.partsList,
    appliances: result.appliances,
    ...(result.version === 2 && result.project
      ? {
          version: 2,
          activeRoomId: result.activeRoomId ?? result.project.activeRoomId,
          activeRoomName: result.activeRoomName ?? result.layout.name,
          rooms: result.rooms ?? result.project.rooms.map((room) => ({
            id: room.id,
            name: room.name,
            finish: room.finish,
            preset: room.preset,
            wallSummary: room.walls.map((wall) => ({
              name: wall.name,
              lengthIn: wall.lengthIn,
              itemCount: wall.items.length,
              openingCount: wall.openings.length,
            })),
          })),
        }
      : {}),
  })
  process.exit(0)
}

usage()
