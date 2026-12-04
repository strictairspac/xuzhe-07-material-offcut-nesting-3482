import type {
  Field,
  HandoffOrder,
  Knot,
  KnotFace,
  LayoutGeometry,
  PlanCollision,
  Parameters,
  RectShape,
} from '../core/types'

/**
 * 余板与量测面约定
 * ----------------
 * 试排坐标统一使用“板左上角”坐标系：x 沿板长边（0 → 板长），y 沿板短边（0 → 板宽）。
 * A 面是试排基准面（排版图与锯缝核对都在该面坐标系内）。
 * B 面是把余板沿长边翻面后量测的一面：绕长边轴翻转 180° 后，长向坐标 x 同向，
 * 短向坐标镜像。登记时保留各面抄录的原始坐标与面别，排版/核对前再换算，
 * 避免把 B 面坐标直接抄进 A 面坐标系而把硬节位置抄反。
 */

export type BoardSpec = {
  id: string
  name: string
  /** 净尺长边 mm（对应演算参数 width）。 */
  length: number
  /** 净尺短边 mm（对应演算参数 height）。 */
  short: number
}

export const boards: BoardSpec[] = [
  { id: 'WO-18', name: '胡桃木余板 WO-18 · 620 × 430', length: 620, short: 430 },
  { id: 'WO-19', name: '短档余板 WO-19 · 375 × 420', length: 375, short: 420 },
]

export function boardById(id: string | undefined): BoardSpec | undefined {
  return boards.find(board => board.id === id)
}

export function boardForParameters(parameters: Parameters, boardId?: string): BoardSpec {
  const known = boardById(boardId)
  if (known) return known
  const length = Number(parameters.width) || 0
  const short = Number(parameters.height) || 0
  return { id: boardId ?? 'BOARD', name: `当前余板 · ${length} × ${short}`, length, short }
}

export const knotFields: Field[] = [
  { key: 'x', label: '长边坐标（自板左端）', type: 'number', unit: 'mm', min: 0, max: 3000, step: 1 },
  { key: 'y', label: '短边坐标（自板长边）', type: 'number', unit: 'mm', min: 0, max: 3000, step: 1 },
  { key: 'width', label: '硬节长（沿长边）', type: 'number', unit: 'mm', min: 1, max: 3000, step: 1 },
  { key: 'height', label: '硬节宽（沿短边）', type: 'number', unit: 'mm', min: 1, max: 3000, step: 1 },
]

export const faceOptions: { value: KnotFace; label: string; hint: string }[] = [
  { value: 'A', label: 'A 面 · 试排基准面', hint: '坐标即排版坐标，直接参与避让。' },
  { value: 'B', label: 'B 面 · 沿长边翻面量测', hint: '保留抄录坐标，系统按短边镜像换算到 A 面。' },
]

/** 把任意面别的硬节矩形换算到试排基准面（A 面）坐标系。 */
export function normalizeKnotRect(knot: Pick<Knot, 'face' | 'x' | 'y' | 'width' | 'height'>, boardShort: number): RectShape & { face: KnotFace; raw: RectShape } {
  const raw: RectShape = { x: knot.x, y: knot.y, width: knot.width, height: knot.height }
  if (isFlippedFace(knot.face)) {
    // 沿长边翻面：短边区间 [y, y+h] 镜像为 [boardShort - y - h, boardShort - y]。
    return {
      x: knot.x,
      y: Math.max(0, boardShort - knot.y - knot.height),
      width: knot.width,
      height: knot.height,
      face: 'B',
      raw,
    }
  }
  return { ...raw, face: 'A', raw }
}

/** 兼容不同录入口径的翻面标记。 */
export function isFlippedFace(face: string | undefined): boolean {
  return face === 'B' || face === 'back' || face === 'opposite' || face === '反面' || face === '翻面'
}

export function rectsOverlap(a: RectShape, b: RectShape): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

export function intersectRect(a: RectShape, b: RectShape): RectShape | undefined {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined
}

/** 锯缝预留带还原为矩形。 */
export function cutRect(cut: LayoutGeometry['cuts'][number]): RectShape {
  return cut.axis === 'x'
    ? { x: cut.x, y: cut.y, width: cut.length, height: cut.kerf }
    : { x: cut.x, y: cut.y, width: cut.kerf, height: cut.length }
}

export type CollisionTarget = {
  kind: PlanCollision['kind']
  targetId: string
  targetName: string
  through: boolean
  targetRect: RectShape
}

/**
 * 核对一份排版几何（零件 + 整条锯缝）与一组硬节。
 * 硬节先按量测面换算到基准面；零件矩形与贯穿整板的锯缝都必须避开两面硬节。
 * 非贯穿锯缝也一并检出并标记 through=false，供页面提示，但停用判定以零件/贯穿缝为准。
 */
export function findPlanCollisions(geometry: LayoutGeometry, knots: Knot[], frame: { length: number; short: number }): PlanCollision[] {
  const boardFrame: RectShape = { x: 0, y: 0, width: frame.length, height: frame.short }
  const normalized = knots.map(knot => ({ knot, rect: normalizeKnotRect(knot, frame.short) }))
  const targets: CollisionTarget[] = [
    ...geometry.placements.map(placement => ({
      kind: 'part' as const,
      targetId: placement.itemId,
      targetName: `零件 ${placement.name}（第 ${placement.order} 刀序）`,
      through: false,
      targetRect: { x: placement.x, y: placement.y, width: placement.width, height: placement.height },
    })),
    ...geometry.cuts.map(cut => ({
      kind: 'kerf' as const,
      targetId: cut.id,
      targetName: cut.through ? '贯穿当前板块的整条锯缝' : '板内锯缝',
      through: cut.through,
      targetRect: intersectRect(cutRect(cut), boardFrame) ?? cutRect(cut),
    })),
  ]
  const collisions: PlanCollision[] = []
  for (const target of targets) {
    for (const { knot, rect } of normalized) {
      if (!rectsOverlap(target.targetRect, rect)) continue
      collisions.push({
        kind: target.kind,
        targetId: target.targetId,
        targetName: target.targetName,
        through: target.through,
        targetRect: target.targetRect,
        knotId: knot.id,
        knotLabel: knot.label || knot.id,
        face: rect.face,
        knotRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        knotSnapshot: {
          face: knot.face,
          x: knot.x,
          y: knot.y,
          width: knot.width,
          height: knot.height,
          label: knot.label || knot.id,
        },
      })
    }
  }
  return collisions
}

/** 停用判定：零件撞上硬节，或贯穿整板的整条锯缝撞上硬节。 */
export function isBlockingCollision(collision: PlanCollision): boolean {
  return collision.kind === 'part' || collision.through
}

export function blockingKnotIds(collisions: PlanCollision[]): string[] {
  return [...new Set(collisions.filter(isBlockingCollision).map(collision => collision.knotId))]
}

/** 硬节记录当前是否已被更正（与签发时留存的坐标快照不同）。 */
export function knotWasCorrected(order: HandoffOrder, knot: Knot | undefined): boolean {
  const snapshot = order.collisions.find(collision => collision.knotId === knot?.id)?.knotSnapshot
  if (!snapshot || !knot) return false
  return snapshot.face !== knot.face || snapshot.x !== knot.x || snapshot.y !== knot.y ||
    snapshot.width !== knot.width || snapshot.height !== knot.height || snapshot.label !== knot.label
}

/** 生成工位单号。 */
export function orderCode(at: string, id: string): string {
  const day = at.slice(0, 10).replace(/-/g, '')
  return `JJ-${day}-${id.slice(0, 4).toUpperCase()}`
}

/** 示例硬节：A 面一枚；B 面一枚按长边翻面换算后落在 WO-18 首件区域，用于演示“抄反”。 */
export function demoKnots(boardId: string, now: string): Knot[] {
  if (boardId === 'WO-18') {
    return [
      {
        id: 'DEMO-KNOT-WO18-A1', boardId, face: 'A',
        x: 468, y: 296, width: 28, height: 22,
        label: 'A 面节疤 K-A1', note: '胡桃木活节，周围有顺纹裂纹。',
        at: now, revision: 1,
      },
      {
        // 实测抄录值在短边 366 附近；沿长边翻面镜像（430 - 366 - 24 = 40）后位于 (60,40)。
        id: 'DEMO-KNOT-WO18-B1', boardId, face: 'B',
        x: 60, y: 366, width: 30, height: 24,
        label: 'B 面节疤 K-B1', note: '翻面后量得，坐标勿直接按 A 面抄排。',
        at: now, revision: 1,
      },
    ]
  }
  return [
    {
      id: `DEMO-KNOT-${boardId}-A1`, boardId, face: 'A',
      x: 120, y: 200, width: 24, height: 20,
      label: 'A 面节疤 K-A1', note: '小板上的小结疤。',
      at: now, revision: 1,
    },
  ]
}

/** 校验一条硬节登记，返回错误文案；通过返回空串。 */
export function validateKnot(knot: Knot, board: BoardSpec): string {
  if (!knot.label.trim()) return '请填写硬节编号或说明。'
  const nums: [number, string, number][] = [
    [knot.x, '长边坐标', board.length],
    [knot.y, '短边坐标', board.short],
    [knot.width, '硬节长', board.length],
    [knot.height, '硬节宽', board.short],
  ]
  for (const [value, label, max] of nums) {
    if (!Number.isFinite(value)) return `${label}需要填写有效数值。`
    if (value < 0) return `${label}不能为负数。`
    if (value === 0 && (label === '硬节长' || label === '硬节宽')) return `${label}应大于 0。`
    if (value > max) return `${label}不能超过余板净尺 ${max} mm。`
  }
  if (knot.x + knot.width > board.length + 1e-6) return '硬节沿长边超出余板范围，请复核坐标与尺寸。'
  if (knot.y + knot.height > board.short + 1e-6) return '硬节沿短边超出余板范围，请复核量测面与坐标。'
  if (!faceOptions.some(option => option.value === knot.face)) return '请选择硬节的量测面。'
  return ''
}
