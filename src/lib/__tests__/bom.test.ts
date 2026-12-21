import { describe, expect, it } from 'vitest'
import { buildProjectBom, orderListCsv } from '../bom'
import { placeSku } from '../layout'
import { addRoomToProject, createProject } from '../project'
import type { Layout } from '../types'

function withCabinet(layout: Layout, sku: string): Layout {
  return placeSku(layout, layout.walls[0].id, sku, 'lower', 0)
}

describe('whole-house BOM and CSV scope', () => {
  it('preserves room names that contain ", " in the aggregated breakdown', () => {
    let project = createProject('Example House', 'Shaker White')
    project = {
      ...project,
      rooms: [{ ...withCabinet(project.rooms[0], 'B30'), name: 'Kitchen', finish: 'Shaker White' }],
    }
    project = addRoomToProject(project, 'laundry', 'Laundry, Upstairs', 'Shaker White')
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.name === 'Laundry, Upstairs' ? withCabinet(room, 'B30') : room)),
    }

    const row = buildProjectBom(project).find((entry) => entry.sku === 'B30')
    expect(row?.roomBreakdown).toBe('Kitchen (1), Laundry, Upstairs (1)')
    expect(row?.rooms).toEqual(['Kitchen', 'Laundry, Upstairs'])
  })

  it('exports Current Room Only CSV without the rest of the house', () => {
    let project = createProject('Example House', 'Shaker White')
    project = {
      ...project,
      rooms: [{ ...withCabinet(project.rooms[0], 'B30'), name: 'Kitchen', finish: 'Shaker White' }],
    }
    project = addRoomToProject(project, 'laundry', 'Laundry Room', 'Shaker White')
    const laundry = withCabinet(project.rooms.find((room) => room.name === 'Laundry Room')!, 'B24')
    project = {
      ...project,
      rooms: project.rooms.map((room) => (room.id === laundry.id ? laundry : room)),
      activeRoomId: laundry.id,
    }

    const current = orderListCsv('room', project, laundry)
    const house = orderListCsv('house', project, laundry)
    expect(current.filename).toContain('Laundry Room')
    expect(current.filename).toContain('current-room')
    expect(current.csv).toContain('B24')
    expect(current.csv).not.toContain('B30')
    expect(house.filename).toContain('whole-house')
    expect(house.csv).toContain('B24')
    expect(house.csv).toContain('B30')
  })
})
