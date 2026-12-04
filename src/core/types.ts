export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue>; boardId?: string }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }
export type Parameters = Record<string, InputValue>

/** 量测面：A 为试排基准面（板面左上角坐标即排版坐标）；B 为沿长边翻面后量测的另一面。 */
export type KnotFace = 'A' | 'B'
export type Knot = {
  id: string
  /** 所属余板编号，关联方案的 boardId，如 WO-18。 */
  boardId: string
  /** 按实际量测面登记；B 面坐标保留抄录原值，排版前按长边翻面镜像换算。 */
  face: KnotFace
  /** 量测面坐标系内的硬节外接矩形左上角：x 沿板长边，mm。 */
  x: number
  /** 量测面坐标系内的硬节外接矩形左上角：y 沿板短边，mm。 */
  y: number
  /** 硬节外接矩形沿长边尺寸，mm。 */
  width: number
  /** 硬节外接矩形沿短边尺寸，mm。 */
  height: number
  label: string
  note: string
  at: string
  /** 更正次数：更正硬节只更新记录，不会放行已停用的旧交接单。 */
  revision: number
  updatedAt?: string
}

export type LayoutPlacement = {
  /** 刀序，从 1 开始。 */
  order: number
  itemId: string
  name: string
  x: number
  y: number
  width: number
  height: number
  rotated: boolean
}

/** 一条锯缝预留带：axis 为锯缝走向（沿 x 或沿 y），几何带宽度等于锯缝 kerf。 */
export type KerfCut = {
  id: string
  axis: 'x' | 'y'
  /** 锯缝带左上角（与矩形坐标同框）。 */
  x: number
  y: number
  /** 沿走向的长度。 */
  length: number
  kerf: number
  /** 是否为贯穿当前板块净面的整条锯缝。 */
  through: boolean
}

export type RectShape = { x: number; y: number; width: number; height: number }

/** 硬节与零件/锯缝的一处冲突，坐标均已换算到试排基准面。 */
export type PlanCollision = {
  kind: 'part' | 'kerf'
  targetId: string
  targetName: string
  through: boolean
  targetRect: RectShape
  knotId: string
  knotLabel: string
  face: KnotFace
  /** 换算到基准面后的硬节矩形。 */
  knotRect: RectShape
  /** 登记时的原始量测坐标（B 面为抄录值），用于停用单上追溯挡路硬节。 */
  knotSnapshot: { face: KnotFace; x: number; y: number; width: number; height: number; label: string }
}

export type LayoutGeometry = {
  boardLength: number
  boardShort: number
  trim: number
  kerf: number
  placements: LayoutPlacement[]
  cuts: KerfCut[]
  /** 演算时按当时硬节避让后仍检出的冲突（正常应为空）。 */
  collisions: PlanCollision[]
}

export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot; layout?: LayoutGeometry }
export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  /** 该次演算实际勾选的零件编号，交接单“从原选件另排”据此还原。 */
  itemIds?: string[]
  /** 该方案对应的余板编号。 */
  boardId?: string
  result: Result
}
export type Handoff = { runId: string; at: string; note: string }

/** 交接单生命周期：active 正常开料；stopped 因新硬节挡路停用（永不自动放行）。 */
export type OrderStatus = 'active' | 'stopped'
export type OrderKind = 'original' | 'replacement'
export type HandoffOrder = {
  id: string
  /** 工位可见单号，如 JJ-20261204-AB12。 */
  code: string
  runId: string
  boardId: string
  scenario: string
  /** 签发时的原选件编号清单，另排时原样使用。 */
  itemIds: string[]
  note: string
  at: string
  kind: OrderKind
  status: OrderStatus
  /** 签发核对时命中的全部硬节冲突；停用单据此可查到挡路硬节。 */
  collisions: PlanCollision[]
  blockingKnotIds: string[]
  /** 已为本单生成的替代单（重试幂等：有值后不再重复发单）。 */
  replacementId?: string
  replacementRunId?: string
  /** 替代单指向的停用旧单。 */
  replacementOf?: string
  /** 签发时硬节记录的总修订版本，便于追溯“同时提交”的核对口径。 */
  knotRevision?: number
}

export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  knots: Knot[]
  orders: HandoffOrder[]
  role: Role
}
