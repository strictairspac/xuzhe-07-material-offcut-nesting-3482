import { blockingKnotIds, findPlanCollisions, orderCode } from './knots'
import type { HandoffOrder, Knot, Snapshot } from '../core/types'

export type IssueOrderInput = {
  run: Snapshot
  itemIds: string[]
  boardId: string
  note: string
  at: string
  id: string
  knots: Knot[]
  kind?: HandoffOrder['kind']
  replacementOf?: string
}

/**
 * 签发交接单的纯领域逻辑：以演算快照中的结构化排版为准，
 * 用提交时刻最新的硬节登记（含 B 面翻面换算）核对零件与贯穿整板锯缝。
 * 碰到新硬节的单置为 stopped 并留存挡路硬节快照；其余单 active 照常开料。
 */
export function buildOrder(input: IssueOrderInput): HandoffOrder {
  const { run, itemIds, boardId, note, at, id, knots } = input
  const frame = {
    length: Number(run.parameters.width) || 0,
    short: Number(run.parameters.height) || 0,
  }
  const boardKnots = knots.filter(knot => knot.boardId === boardId)
  const geometry = run.result.layout ?? {
    boardLength: frame.length,
    boardShort: frame.short,
    trim: Number(run.parameters.trim) || 0,
    kerf: Number(run.parameters.kerf) || 0,
    placements: [],
    cuts: [],
    collisions: [],
  }
  const collisions = findPlanCollisions(geometry, boardKnots, frame)
  const blockers = blockingKnotIds(collisions)
  return {
    id,
    code: orderCode(at, id),
    runId: run.id,
    boardId,
    scenario: run.scenario,
    itemIds: [...itemIds],
    note: note.trim(),
    at,
    kind: input.kind ?? 'original',
    status: blockers.length ? 'stopped' : 'active',
    collisions,
    blockingKnotIds: blockers,
    knotRevision: boardKnots.reduce((max, knot) => Math.max(max, knot.revision || 1), 0),
    replacementOf: input.replacementOf,
  }
}

/** 幂等键：同一停用旧单的“从原选件另排”重试只允许产生一张替代单。 */
export function replacementKey(orderId: string): string {
  return `replacement:${orderId}`
}
