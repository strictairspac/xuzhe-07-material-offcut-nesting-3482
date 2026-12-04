import { fields, seedRecords } from '../domain/records'
import { controls, scenarios } from '../domain/controls'
import { boardById, demoKnots, validateKnot } from '../domain/knots'
import { buildOrder } from '../domain/orders'
import { readState, writeState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Handoff, Item, Knot, Parameters, Role, State } from './types'

function freshState(): State {
  return { items: structuredClone(seedRecords), runs: [], handoffs: [], knots: [], orders: [], role: 'operator' }
}

function restoreState(): State {
  const stored = readState()
  if (!stored) return freshState()
  const fallback = freshState()
  return {
    ...fallback,
    ...stored,
    items: Array.isArray(stored.items) ? stored.items : fallback.items,
    runs: Array.isArray(stored.runs) ? stored.runs : [],
    handoffs: Array.isArray(stored.handoffs) ? stored.handoffs : [],
    knots: Array.isArray(stored.knots) ? stored.knots : [],
    orders: Array.isArray(stored.orders) ? stored.orders : [],
    role: ['operator', 'reviewer', 'reader'].includes(stored.role) ? stored.role : 'operator',
  }
}

export function createWorkspace() {
  let current: State = restoreState()
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      const scenarioDef = scenarios.find(row => row.name === scenario)
      try {
        const run = createSnapshot(items, parameters, scenario, {
          itemIds: [...selected],
          boardId: scenarioDef?.boardId,
          knots: current.knots,
        })
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    /** 旧版签发入口：保留交接凭证记录，新流程请使用 issueOrder。 */
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    /** 登记或更正一条硬节（按测量面保存原始坐标）。更正不会改动任何交接单状态。 */
    saveKnot(source: Knot) {
      if (current.role !== 'operator') return '硬节量测登记仅录入员可操作。'
      const board = boardById(source.boardId) ?? { id: source.boardId, name: source.boardId, length: 3000, short: 3000 }
      const knot: Knot = {
        ...source,
        label: source.label.trim(),
        note: source.note.trim(),
        x: Number(source.x), y: Number(source.y), width: Number(source.width), height: Number(source.height),
      }
      const error = validateKnot(knot, board)
      if (error) return error
      const existing = current.knots.find(item => item.id === knot.id)
      if (existing) {
        const updated: Knot = { ...knot, at: existing.at, revision: (existing.revision || 1) + 1, updatedAt: new Date().toISOString() }
        return commit({ ...current, knots: current.knots.map(item => item.id === updated.id ? updated : item) })
      }
      const record: Knot = { ...knot, id: knot.id || crypto.randomUUID(), at: knot.at || new Date().toISOString(), revision: 1 }
      return commit({ ...current, knots: [...current.knots, record] })
    },
    removeKnot(id: string) {
      if (current.role !== 'operator') return '硬节量测登记仅录入员可操作。'
      return commit({ ...current, knots: current.knots.filter(knot => knot.id !== id) })
    },
    /** 一键补入当前余板的示例硬节（幂等，不覆盖已登记记录）。 */
    loadDemoKnots(boardId: string) {
      if (current.role !== 'operator') return '硬节量测登记仅录入员可操作。'
      const now = new Date().toISOString()
      const additions = demoKnots(boardId, now).filter(demo => !current.knots.some(knot => knot.id === demo.id))
      if (!additions.length) return ''
      return commit({ ...current, knots: [...current.knots, ...additions] })
    },
    /**
     * 签发交接单：与“补记硬节”在同一工作区状态内核对。
     * 命中新硬节的单停用并留存挡路硬节；其余单正常签发开料。
     */
    issueOrder(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.orders.some(order => order.runId === runId)) return '这份演算已签发交接单，请勿重复签发。'
      const boardId = run.boardId ?? scenarios.find(row => row.name === run.scenario)?.boardId ?? current.knots[0]?.boardId ?? 'WO-18'
      const at = new Date().toISOString()
      const order = buildOrder({
        run,
        itemIds: run.itemIds ?? [],
        boardId,
        note,
        at,
        id: crypto.randomUUID(),
        knots: current.knots,
        kind: 'original',
      })
      const legacy: Handoff = { runId, at, note: note.trim() }
      const handoffs = current.handoffs.some(handoff => handoff.runId === runId)
        ? current.handoffs
        : [legacy, ...current.handoffs]
      return commit({ ...current, orders: [order, ...current.orders], handoffs })
    },
    /**
     * 停用单“从原选件另排”：用旧单留存的原选件与参数重新演算（按最新硬节避让），
     * 并生成一张替代单。同一旧单重复重试只返回已有替代单，不重复发单。
     * 更正硬节不会重新放行旧停用单；本动作是唯一的恢复路径。
     */
    relayoutOrder(orderId: string) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const order = current.orders.find(row => row.id === orderId)
      if (!order) return '交接单不存在。'
      if (order.replacementId) return ''
      const run = current.runs.find(row => row.id === order.runId)
      if (!run) return '原演算记录已经不存在，无法从原选件另排。'
      const items = current.items.filter(item => order.itemIds.includes(item.id))
      if (!items.length) return '原选件记录已缺失，无法从原选件另排。'
      const at = new Date().toISOString()
      const newRun = createSnapshot(items, run.parameters, `${order.scenario} · 避节复排`, {
        itemIds: [...order.itemIds],
        boardId: order.boardId,
        knots: current.knots,
      })
      const replacement = buildOrder({
        run: newRun,
        itemIds: order.itemIds,
        boardId: order.boardId,
        note: order.note,
        at,
        id: crypto.randomUUID(),
        knots: current.knots,
        kind: 'replacement',
        replacementOf: order.id,
      })
      const refreshedOld = { ...order, replacementId: replacement.id, replacementRunId: newRun.id }
      return commit({
        ...current,
        runs: [newRun, ...current.runs],
        orders: [replacement, ...current.orders.map(row => row.id === order.id ? refreshedOld : row)],
      })
    },
  }
}

export const workspace = createWorkspace()
