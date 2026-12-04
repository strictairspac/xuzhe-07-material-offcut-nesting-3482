import type { Item, KerfCut, Knot, LayoutPlacement, Parameters, PlanCollision, Result } from '../core/types'
import { cutRect, findPlanCollisions, normalizeKnotRect, rectsOverlap, intersectRect } from './knots'

type Rect = { x: number; y: number; width: number; height: number }
type Orientation = { width: number; height: number; rotated: boolean }
type Candidate = {
  space: Rect
  px: number
  py: number
  width: number
  height: number
  rotated: boolean
  short: number
  long: number
  origin: boolean
  shift: number
}
export type EvaluateOptions = { knots?: Knot[] }

const EPS = 1e-6

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 矩形 R 减去障碍 O（O 与 R 相交）后得到的互不重叠矩形片。 */
function subtractPieces(space: Rect, obstacle: Rect): Rect[] {
  const overlap = intersectRect(space, obstacle)
  if (!overlap) return [space]
  const pieces: Rect[] = []
  if (overlap.x > space.x) pieces.push({ x: space.x, y: space.y, width: overlap.x - space.x, height: space.height })
  if (overlap.x + overlap.width < space.x + space.width) {
    pieces.push({ x: overlap.x + overlap.width, y: space.y, width: space.x + space.width - overlap.x - overlap.width, height: space.height })
  }
  if (overlap.y > space.y) pieces.push({ x: overlap.x, y: space.y, width: overlap.width, height: overlap.y - space.y })
  if (overlap.y + overlap.height < space.y + space.height) {
    pieces.push({ x: overlap.x, y: overlap.y + overlap.height, width: overlap.width, height: space.y + space.height - overlap.y - overlap.height })
  }
  return pieces.filter(piece => piece.width > 0 && piece.height > 0)
}

/**
 * 在一个可用矩形内为零件寻找锚点。
 * 无硬节时只有空间左上角一个锚点，排序与旧快速首件算法完全一致；
 * 有硬节时额外生成贴近硬节边缘的候选锚点，并要求零件与锯缝带都不压硬节。
 */
function candidatesForSpace(space: Rect, orientation: Orientation, knots: Rect[], kerf: number, boardFrame: Rect): Candidate[] {
  const { width, height } = orientation
  if (width > space.width + EPS || height > space.height + EPS) return []
  const minX = space.x
  const maxX = space.x + space.width - width
  const minY = space.y
  const maxY = space.y + space.height - height
  const anchors = new Map<string, [number, number]>()
  const addAnchor = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    const px = clamp(x, minX, maxX)
    const py = clamp(y, minY, maxY)
    if (!Number.isFinite(px) || !Number.isFinite(py)) return
    anchors.set(`${px.toFixed(3)}:${py.toFixed(3)}`, [px, py])
  }
  addAnchor(space.x, space.y)
  addAnchor(space.x + space.width - width, space.y + space.height - height)
  for (const knot of knots) {
    const right = knot.x + knot.width
    const bottom = knot.y + knot.height
    for (const x of [knot.x - width, knot.x - width - kerf, knot.x, right - width, right, right + kerf]) {
      addAnchor(x, space.y)
      addAnchor(x, space.y + space.height - height)
    }
    for (const y of [knot.y - height, knot.y - height - kerf, knot.y, bottom - height, bottom, bottom + kerf]) {
      addAnchor(space.x, y)
      addAnchor(space.x + space.width - width, y)
    }
    for (const x of [knot.x - width - kerf, right + kerf]) {
      for (const y of [knot.y - height - kerf, bottom + kerf]) addAnchor(x, y)
    }
  }
  const across = space.width - width
  const down = space.height - height
  const candidates: Candidate[] = []
  for (const [px, py] of anchors.values()) {
    const origin = Math.abs(px - space.x) < EPS && Math.abs(py - space.y) < EPS
    const partRect: Rect = { x: px, y: py, width, height }
    if (knots.some(knot => rectsOverlap(partRect, knot))) continue
    const probe = splitAround({ space, px, py, width, height, origin }, kerf, false, 'probe')
    const cutClear = probe.cuts.every(cut => {
      const strip = intersectRect(cutRect(cut), boardFrame) ?? cutRect(cut)
      return !knots.some(knot => rectsOverlap(strip, knot))
    })
    if (!cutClear) continue
    candidates.push({
      space, px, py, width, height, rotated: orientation.rotated,
      short: Math.min(across, down), long: Math.max(across, down), origin,
      shift: (px - space.x) + (py - space.y),
    })
  }
  return candidates
}

function choose(spaces: Rect[], width: number, height: number, lock: boolean, knots: Rect[], kerf: number, boardFrame: Rect): Candidate | undefined {
  const orientations: Orientation[] = [{ width, height, rotated: false }]
  if (!lock && width !== height) orientations.push({ width: height, height: width, rotated: true })
  return spaces
    .flatMap(rect => orientations.flatMap(orientation => candidatesForSpace(rect, orientation, knots, kerf, boardFrame)))
    .sort((a, b) => a.short - b.short || a.long - b.long || a.space.y - b.space.y || a.space.x - b.space.x || a.shift - b.shift || a.py - b.py || a.px - b.px)[0]
}

type SplitResult = { spaces: Rect[]; cuts: KerfCut[] }

type SplitPlacement = Pick<Candidate, 'space' | 'px' | 'py' | 'width' | 'height' | 'origin'>

/**
 * 按落位候选切分剩余空间并记录锯缝带。
 * 左上角落位（无硬节的默认路径）保持旧 cut() 的两残块与贯通缝判定；
 * 偏移落位时围绕零件（含锯缝余量）做互不重叠的矩形切分。
 */
function splitAround(candidate: SplitPlacement, kerf: number, boardLevel: boolean, idPrefix: string): SplitResult {
  const { space: rect, width, height, px, py, origin } = candidate
  if (origin) {
    const horizontal = rect.width - width - kerf
    const vertical = rect.height - height - kerf
    const right = { x: rect.x + width + kerf, y: rect.y, width: horizontal, height }
    const bottom = { x: rect.x, y: rect.y + height + kerf, width, height: vertical }
    let cutLine: KerfCut
    if (horizontal > vertical) {
      right.height = rect.height
      cutLine = { id: idPrefix, axis: 'y', x: rect.x + width, y: rect.y, length: rect.height, kerf, through: boardLevel }
    } else {
      bottom.width = rect.width
      cutLine = { id: idPrefix, axis: 'x', x: rect.x, y: rect.y + height, length: rect.width, kerf, through: boardLevel }
    }
    return {
      spaces: [right, bottom].filter(space => space.width > 0 && space.height > 0),
      cuts: [cutLine],
    }
  }
  // 偏移落位：零件外扩锯缝余量作为占位块，从当前空间切出四片互不重叠余料。
  const blocked: Rect = { x: px - kerf, y: py - kerf, width: width + 2 * kerf, height: height + 2 * kerf }
  const pieces = subtractPieces(rect, blocked)
  const cuts: KerfCut[] = []
  if (py > rect.y + EPS) cuts.push({ id: `${idPrefix}-cut-top`, axis: 'x', x: px, y: py - kerf, length: width, kerf, through: false })
  if (py + height < rect.y + rect.height - EPS) cuts.push({ id: `${idPrefix}-cut-bottom`, axis: 'x', x: px, y: py + height, length: width, kerf, through: false })
  if (px > rect.x + EPS) cuts.push({ id: `${idPrefix}-cut-left`, axis: 'y', x: px - kerf, y: py, length: height, kerf, through: false })
  if (px + width < rect.x + rect.width - EPS) cuts.push({ id: `${idPrefix}-cut-right`, axis: 'y', x: px + width, y: py, length: height, kerf, through: false })
  return { spaces: pieces, cuts }
}

export function evaluate(items: Item[], parameters: Parameters, options: EvaluateOptions | Knot[] = {}): Result {
  const opts: EvaluateOptions = Array.isArray(options) ? { knots: options } : options
  const knots = opts.knots ?? []
  const trim = Math.max(0, Number(parameters.trim) || 0)
  const kerf = Math.max(0, Number(parameters.kerf) || 0)
  const boardLength = Math.max(0, Number(parameters.width) || 0)
  const boardShort = Math.max(0, Number(parameters.height) || 0)
  const width = Math.max(0, boardLength - 2 * trim)
  const height = Math.max(0, boardShort - 2 * trim)
  const net: Rect = { x: trim, y: trim, width, height }
  const boardFrame: Rect = { x: 0, y: 0, width: boardLength, height: boardShort }
  const knotRects: Rect[] = knots.map(knot => normalizeKnotRect(knot, boardShort))
  let spaces: Rect[] = width && height ? [net] : []
  const queue = items.map(item => ({ item, width: Number(item.values.width), height: Number(item.values.height) }))
    .sort((a, b) => b.width * b.height - a.width * a.height || a.item.id.localeCompare(b.item.id))
  let placed = 0
  let used = 0
  const findings: Result['findings'] = []
  const marks: Result['plot']['marks'] = []
  const placements: LayoutPlacement[] = []
  const cuts: KerfCut[] = []
  for (const entry of queue) {
    const { item } = entry
    const fit = entry.width > 0 && entry.height > 0
      ? choose(spaces, entry.width, entry.height, item.values.grain === '锁定长边', knotRects, kerf, boardFrame)
      : undefined
    if (!fit) {
      findings.push({ id: item.id, title: item.name, detail: '现有净空或纹向不满足，请另找余板。', value: '待改板', tone: 'warn' })
      marks.push({ label: item.name, value: 0, limit: Math.max(0, entry.width * entry.height || 0) / 100, group: '待改板' })
      continue
    }
    const boardLevel = fit.space === net && fit.origin
    const { spaces: residual, cuts: cutLines } = splitAround(fit, kerf, boardLevel, `cut-${placed + 1}`)
    spaces = [...spaces.filter(rect => rect !== fit.space), ...residual]
    const area = fit.width * fit.height
    used += area
    placed += 1
    placements.push({
      order: placed,
      itemId: item.id,
      name: item.name,
      x: fit.px,
      y: fit.py,
      width: fit.width,
      height: fit.height,
      rotated: fit.rotated,
    })
    cuts.push(...cutLines)
    findings.push({ id: item.id, title: item.name, detail: `第 ${placed} 刀序 · 起点 (${fit.px}, ${fit.py}) mm${fit.rotated ? ' · 旋转 90°' : ' · 保持朝向'}`, value: `${fit.width} × ${fit.height} mm`, tone: 'good' })
    marks.push({ label: item.name, value: area / 100, group: '已入版' })
  }
  const pending = items.length - placed
  const largest = Math.max(0, ...spaces.map(rect => rect.width * rect.height))
  const collisions: PlanCollision[] = findPlanCollisions(
    { boardLength, boardShort, trim, kerf, placements, cuts, collisions: [] },
    knots,
    { length: boardLength, short: boardShort },
  )
  return {
    headline: !items.length ? '待录入零件' : pending ? `${pending} 件待改板` : '本单零件均已入版',
    summary: `可用净尺 ${width} × ${height} mm，车间按板左上角复核试排坐标。`,
    metrics: [
      { label: '入版数量', value: `${placed} / ${items.length}`, detail: '已分配可切矩形' },
      { label: '净面利用率', value: `${(width && height ? used / (width * height) * 100 : 0).toFixed(1)}%`, detail: '零件面积 ÷ 去修边后的净面' },
      { label: '最大连续余料', value: `${Math.round(largest / 100)} cm²`, detail: '可回库的最大剩余矩形' },
    ],
    findings,
    plot: { title: '各零件实际占用面积', unit: 'cm²', variant: 'bars', marks },
    layout: { boardLength, boardShort, trim, kerf, placements, cuts, collisions },
  }
}
