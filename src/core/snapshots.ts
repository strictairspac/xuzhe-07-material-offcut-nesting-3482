import { evaluate } from '../domain/analysis'
import type { Item, Knot, Parameters, Snapshot } from './types'

export type SnapshotMeta = {
  itemIds?: string[]
  boardId?: string
  knots?: Knot[]
}

export function createSnapshot(items: Item[], values: Parameters, scenario: string, meta: SnapshotMeta = {}): Snapshot {
  const inputs = items.map(item => item.name + ' · ' + item.id)
  const parameters = { ...values }
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    scenario,
    parameters,
    inputs,
    itemIds: meta.itemIds ? [...meta.itemIds] : items.map(item => item.id),
    boardId: meta.boardId,
    result: evaluate(items, parameters, { knots: meta.knots ?? [] }),
  }
}
