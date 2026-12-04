<script setup lang="ts">
import { computed, ref } from 'vue'
import { cutRect, normalizeKnotRect, intersectRect } from '../domain/knots'
import type { Knot, LayoutGeometry, PlanCollision, RectShape } from '../core/types'

const props = withDefaults(defineProps<{
  length: number
  short: number
  trim?: number
  layout?: LayoutGeometry
  knots?: Knot[]
  collisions?: PlanCollision[]
  highlightKnotId?: string
}>(), {
  trim: 0,
  knots: () => [],
  collisions: () => [],
  highlightKnotId: '',
})

const faceView = ref<'all' | 'A' | 'B'>('all')
const margin = 48
const viewBox = computed(() => `-${margin} -${margin + 6} ${props.length + margin * 2} ${props.short + margin * 2 + 6}`)

const knotShapes = computed(() => props.knots
  .map(knot => ({ knot, rect: normalizeKnotRect(knot, props.short) }))
  .filter(item => faceView.value === 'all' || item.rect.face === faceView.value))

const shownCollisions = computed<PlanCollision[]>(() => {
  if (props.collisions.length) return props.collisions
  return props.layout?.collisions ?? []
})

function conflictZone(collision: PlanCollision): RectShape | undefined {
  return intersectRect(collision.targetRect, collision.knotRect)
}

const conflictZones = computed(() => shownCollisions.value
  .map(collision => ({ collision, zone: conflictZone(collision) }))
  .filter((entry): entry is { collision: PlanCollision; zone: RectShape } => Boolean(entry.zone)))

function partLabel(name: string, order: number) {
  return `${order} · ${name}`
}

function isVertical(part: LayoutGeometry['placements'][number]) {
  return part.height > part.width + 12
}

function isHighlight(knotId: string) {
  return props.highlightKnotId === knotId
}

const gridX = computed(() => {
  const step = props.length > 900 ? 100 : 50
  const lines: number[] = []
  for (let x = step; x < props.length; x += step) lines.push(x)
  return lines
})
const gridY = computed(() => {
  const step = props.short > 600 ? 100 : 50
  const lines: number[] = []
  for (let y = step; y < props.short; y += step) lines.push(y)
  return lines
})
</script>

<template>
  <div class="board-plot" data-testid="board-plot">
    <div class="board-legend">
      <span><i class="swatch swatch-part" />零件</span>
      <span><i class="swatch swatch-cut" />锯缝</span>
      <span><i class="swatch swatch-knot-a" />A 面硬节</span>
      <span><i class="swatch swatch-knot-b" />B 面（长边翻面换算）</span>
      <span v-if="shownCollisions.length" class="legend-conflict"><i class="swatch swatch-conflict" />冲突 {{ shownCollisions.length }} 处</span>
      <div class="face-filter" role="group" aria-label="硬节面别筛选">
        <button type="button" :aria-pressed="faceView === 'all'" @click="faceView = 'all'">两面</button>
        <button type="button" :aria-pressed="faceView === 'A'" @click="faceView = 'A'">A 面</button>
        <button type="button" :aria-pressed="faceView === 'B'" @click="faceView = 'B'">B 面换算</button>
      </div>
    </div>
    <svg class="board-svg" :viewBox="viewBox" role="img" :aria-label="`余板 ${length} 乘 ${short} 毫米板面坐标图，含零件、锯缝与两面硬节`">
      <defs>
        <pattern id="knot-hatch-a" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" class="bp-hatch-bg" />
          <line x1="0" y1="0" x2="0" y2="7" class="bp-hatch-line" />
        </pattern>
        <pattern id="knot-hatch-b" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="8" height="8" class="bp-hatch-bg-b" />
          <line x1="0" y1="0" x2="0" y2="8" class="bp-hatch-line-b" />
        </pattern>
      </defs>

      <!-- 板体与修边净面 -->
      <rect class="bp-board" x="0" y="0" :width="length" :height="short" />
      <rect v-if="trim > 0" class="bp-trim" :x="trim" :y="trim" :width="length - 2 * trim" :height="short - 2 * trim" />
      <g class="bp-grid" aria-hidden="true">
        <line v-for="x in gridX" :key="'gx' + x" :x1="x" y1="0" :x2="x" :y2="short" />
        <line v-for="y in gridY" :key="'gy' + y" x1="0" :y1="y" :x2="length" :y2="y" />
      </g>

      <!-- 坐标标注 -->
      <g class="bp-axis" aria-hidden="true">
        <text x="0" :y="short + 22">板左上角 (0,0)</text>
        <text :x="length" :y="short + 22" text-anchor="end">长边 {{ length }} mm →</text>
        <text x="-10" y="14" text-anchor="end">0</text>
        <text x="-10" :y="short + 4" text-anchor="end">{{ short }}</text>
        <text :x="length / 2" y="-16" text-anchor="middle">沿板长边 x（mm）</text>
        <text :transform="`translate(-22 ${short / 2}) rotate(-90)`" text-anchor="middle">沿板短边 y（mm）</text>
      </g>

      <!-- 锯缝预留带 -->
      <g v-if="layout" class="bp-cuts">
        <rect v-for="cut in layout.cuts" :key="cut.id" class="bp-cut" :class="{ through: cut.through }"
          :x="cutRect(cut).x" :y="cutRect(cut).y" :width="Math.max(cutRect(cut).width, cut.kerf > 0 ? 1.5 : 0)"
          :height="Math.max(cutRect(cut).height, cut.kerf > 0 ? 1.5 : 0)"
          data-testid="board-cut" :data-cut-id="cut.id" :data-through="cut.through ? 'true' : 'false'">
          <title>{{ cut.through ? '贯穿当前板块的整条锯缝' : '板内锯缝' }} · {{ cut.axis === 'x' ? '横向' : '纵向' }} · 锯缝 {{ cut.kerf }} mm</title>
        </rect>
        <text v-for="cut in layout.cuts.filter(item => item.through)" :key="'label-' + cut.id" class="bp-cut-label"
          :x="cut.axis === 'y' ? cut.x + cut.kerf + 3 : cut.x + cut.length / 2"
          :y="cut.axis === 'x' ? cut.y + cut.kerf + 12 : cut.y + 12">贯穿锯缝</text>
      </g>

      <!-- 零件 -->
      <g v-if="layout" class="bp-parts">
        <g v-for="part in layout.placements" :key="part.itemId + '-' + part.order">
          <rect class="bp-part" :x="part.x" :y="part.y" :width="part.width" :height="part.height"
            data-testid="board-part" :data-item-id="part.itemId" :data-order="part.order">
            <title>{{ part.name }} · 第 {{ part.order }} 刀序 · 起点 ({{ part.x }}, {{ part.y }}) · {{ part.width }} × {{ part.height }} mm{{ part.rotated ? ' · 旋转 90°' : '' }}</title>
          </rect>
          <text v-if="isVertical(part)" class="bp-part-label vertical"
            :transform="`translate(${part.x + part.width / 2} ${part.y + part.height / 2}) rotate(-90)`"
            text-anchor="middle">{{ partLabel(part.name, part.order) }}{{ part.rotated ? ' ↻' : '' }}</text>
          <text v-else class="bp-part-label" :x="part.x + 6" :y="part.y + 17">{{ partLabel(part.name, part.order) }}{{ part.rotated ? ' ↻' : '' }}</text>
        </g>
      </g>

      <!-- 两面硬节（B 面已换算） -->
      <g class="bp-knots">
        <g v-for="item in knotShapes" :key="item.knot.id" data-testid="board-knot"
          :data-knot-id="item.knot.id" :data-face="item.rect.face" :class="{ highlighted: isHighlight(item.knot.id) }">
          <rect class="bp-knot" :class="'face-' + item.rect.face.toLowerCase()"
            :x="item.rect.x" :y="item.rect.y" :width="item.rect.width" :height="item.rect.height"
            :fill="item.rect.face === 'A' ? 'url(#knot-hatch-a)' : 'url(#knot-hatch-b)'"
            :stroke-width="isHighlight(item.knot.id) ? 3 : 1.6">
            <title>{{ item.knot.label }} · 量测面 {{ item.knot.face }} · 登记坐标 ({{ item.knot.x }}, {{ item.knot.y }}) {{ item.knot.width }}×{{ item.knot.height }} mm · 换算后 ({{ Math.round(item.rect.x) }}, {{ Math.round(item.rect.y) }})</title>
          </rect>
          <text class="bp-knot-label" :class="'face-' + item.rect.face.toLowerCase()"
            :x="item.rect.x + item.rect.width / 2"
            :y="item.rect.y > 26 ? item.rect.y - 5 : item.rect.y + item.rect.height + 13"
            text-anchor="middle">{{ item.knot.label }}{{ item.rect.face === 'B' ? '·翻面' : '' }}</text>
        </g>
      </g>

      <!-- 冲突区域 -->
      <g class="bp-conflicts">
        <rect v-for="(collision, index) in shownCollisions" :key="'conflict-target-' + index" class="bp-conflict-target"
          :x="collision.targetRect.x" :y="collision.targetRect.y" :width="collision.targetRect.width" :height="collision.targetRect.height"
          data-testid="board-conflict" />
        <rect v-for="entry in conflictZones" :key="'conflict-zone-' + entry.collision.knotId + '-' + entry.collision.targetId" class="bp-conflict-zone"
          :x="entry.zone.x" :y="entry.zone.y" :width="entry.zone.width" :height="entry.zone.height" />
      </g>
    </svg>
    <p v-if="!knots.length && !layout" class="board-empty">尚未登记硬节，也没有演算结果。先在左侧登记量测面与坐标，再试排余板。</p>
  </div>
</template>

<style scoped>
.board-plot { min-width: 0; }
.board-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 10px; font-size: 12px; color: var(--muted); }
.board-legend span { display: inline-flex; align-items: center; gap: 5px; }
.swatch { width: 14px; height: 10px; display: inline-block; border: 1px solid var(--line); }
.swatch-part { background: color-mix(in oklch, var(--accent), var(--panel) 55%); border-color: var(--accent); }
.swatch-cut { background: color-mix(in oklch, var(--ink), var(--panel) 30%); }
.swatch-knot-a { background: repeating-linear-gradient(45deg, var(--warn) 0 3px, var(--panel) 3px 6px); border-color: var(--warn); }
.swatch-knot-b { background: repeating-linear-gradient(-45deg, color-mix(in oklch, var(--accent), var(--warn) 40%) 0 3px, var(--panel) 3px 6px); border-color: var(--accent); }
.swatch-conflict { background: var(--warn); }
.legend-conflict { color: var(--warn) !important; font-weight: 600; }
.face-filter { margin-left: auto; display: inline-flex; border: 1px solid var(--line); }
.face-filter button { min-height: 28px; padding: 2px 10px; font-size: 12px; background: var(--panel); color: var(--muted); border: 0; border-inline-end: 1px solid var(--line); }
.face-filter button:last-child { border-inline-end: 0; }
.face-filter button[aria-pressed='true'] { background: var(--panel-strong); color: var(--fg); font-weight: 600; }
.board-svg { width: 100%; height: auto; display: block; background: var(--bg); border: 1px solid var(--line); border-radius: 2px; }
.bp-board { fill: var(--panel); stroke: var(--fg); stroke-width: 2; }
.bp-trim { fill: none; stroke: var(--muted); stroke-width: 1; stroke-dasharray: 6 5; }
.bp-grid line { stroke: var(--line); stroke-width: 0.6; opacity: .55; }
.bp-axis text { font: 600 13px var(--code); fill: var(--muted); }
.bp-cut { fill: color-mix(in oklch, var(--ink), var(--panel) 25%); opacity: .55; }
.bp-cut.through { fill: var(--fg); opacity: .8; }
.bp-cut-label { font: 600 12px var(--heading); fill: var(--fg); paint-order: stroke; stroke: var(--panel); stroke-width: 3px; }
.bp-part { fill: color-mix(in oklch, var(--accent), var(--panel) 62%); stroke: var(--accent); stroke-width: 1.6; }
.bp-part-label { font: 600 13px var(--heading); fill: var(--fg); pointer-events: none; paint-order: stroke; stroke: var(--panel); stroke-width: 3.5px; }
.bp-part-label.vertical { font-size: 12.5px; letter-spacing: .2px; }
.bp-knot { stroke: var(--warn); cursor: default; }
.bp-knot.face-b { stroke: var(--accent); stroke-dasharray: 5 3; }
.bp-knot.g.highlighted rect, g.highlighted .bp-knot { filter: drop-shadow(0 0 5px var(--warn)); }
.bp-hatch-bg { fill: color-mix(in oklch, var(--warn), var(--panel) 78%); }
.bp-hatch-line { stroke: var(--warn); stroke-width: 1.4; }
.bp-hatch-bg-b { fill: color-mix(in oklch, var(--accent), var(--panel) 80%); }
.bp-hatch-line-b { stroke: var(--accent); stroke-width: 1.4; }
.bp-knot-label { font: 600 13px var(--heading); fill: var(--warn); pointer-events: none; paint-order: stroke; stroke: var(--panel); stroke-width: 3.5px; }
.bp-knot-label.face-b { fill: var(--accent); }
.bp-conflict-target { fill: none; stroke: var(--warn); stroke-width: 2.4; stroke-dasharray: 7 4; }
.bp-conflict-zone { fill: var(--warn); opacity: .28; }
.board-empty { margin: 10px 0 0; font-size: 13px; }
@media (max-width: 720px) {
  .face-filter { margin-left: 0; width: 100%; }
  .face-filter button { flex: 1; }
}
</style>
