<script setup lang="ts">
import { ref, watch } from 'vue'
import { faceOptions, normalizeKnotRect } from '../domain/knots'
import type { BoardSpec } from '../domain/knots'
import type { Knot, KnotFace } from '../core/types'

const props = defineProps<{
  board: BoardSpec
  knots: Knot[]
  editable: boolean
  highlightKnotId?: string
  onSave: (knot: Knot) => string
  onRemove: (id: string) => string
  onDemo: (boardId: string) => string
}>()

type Draft = { id: string; face: KnotFace; x: number | ''; y: number | ''; width: number | ''; height: number | ''; label: string; note: string }

function emptyDraft(): Draft {
  return { id: '', face: 'B', x: 120, y: 300, width: 24, height: 20, label: '', note: '' }
}

const draft = ref<Draft>(emptyDraft())
const editingId = ref('')
const confirmingId = ref('')
const error = ref('')
const notice = ref('')

watch(() => props.board.id, () => {
  draft.value = emptyDraft()
  editingId.value = ''
  confirmingId.value = ''
  error.value = ''
  notice.value = ''
})

function resetForm() {
  draft.value = emptyDraft()
  editingId.value = ''
  error.value = ''
}

function edit(knot: Knot) {
  editingId.value = knot.id
  confirmingId.value = ''
  draft.value = {
    id: knot.id,
    face: knot.face,
    x: knot.x,
    y: knot.y,
    width: knot.width,
    height: knot.height,
    label: knot.label,
    note: knot.note,
  }
  error.value = ''
  notice.value = ''
}

function submit() {
  const source: Knot = {
    id: draft.value.id,
    boardId: props.board.id,
    face: draft.value.face,
    x: Number(draft.value.x),
    y: Number(draft.value.y),
    width: Number(draft.value.width),
    height: Number(draft.value.height),
    label: draft.value.label,
    note: draft.value.note,
    at: new Date().toISOString(),
    revision: 1,
  }
  const message = props.onSave(source)
  if (message) {
    error.value = message
    return
  }
  notice.value = editingId.value ? '硬节已更正。停用的旧交接单不会因此重新放行。' : '硬节已按量测面登记，试排与锯缝核对将避让两面硬节。'
  resetForm()
}

function remove(knot: Knot) {
  if (confirmingId.value !== knot.id) {
    confirmingId.value = knot.id
    return
  }
  const message = props.onRemove(knot.id)
  if (message) error.value = message
  else {
    confirmingId.value = ''
    if (editingId.value === knot.id) resetForm()
    notice.value = '硬节记录已删除；已停用的旧交接单仍保留挡路硬节快照。'
  }
}

function loadDemo() {
  const message = props.onDemo(props.board.id)
  error.value = message
  if (!message) notice.value = '已载入示例硬节，可直接试排或对已有演算签发核对。'
}

function converted(knot: Knot) {
  return normalizeKnotRect(knot, props.board.short)
}
</script>

<template>
  <section class="panel knot-panel" data-testid="knot-panel">
    <h2>硬节量测登记 <small class="knot-board-tag">{{ board.name }}</small></h2>
    <p class="knot-rule">余板沿长边翻面量另一面：<strong>按实际量测面登记原始坐标</strong>。B 面坐标会按
      <code>y′ = 板宽 − y − 硬节宽</code> 镜像换算到试排基准面，x 不变；零件与贯穿整板的锯缝同时避让 A/B 两面硬节。</p>

    <form class="knot-form" novalidate @submit.prevent="submit">
      <div class="form-grid compact knot-fields">
        <label class="field knot-face-field"><span>量测面</span>
          <select v-model="draft.face" data-testid="knot-face">
            <option v-for="option in faceOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <small>{{ faceOptions.find(o => o.value === draft.face)?.hint }}</small>
        </label>
        <label class="field"><span>硬节编号/说明</span>
          <input v-model="draft.label" data-testid="knot-label" placeholder="如 K-W18-01" :disabled="!editable" />
        </label>
        <label class="field"><span>长边坐标 x<small>mm</small></span>
          <input v-model.number="draft.x" type="number" min="0" :max="board.length" step="1" data-testid="knot-x" :disabled="!editable" />
        </label>
        <label class="field"><span>短边坐标 y<small>mm</small></span>
          <input v-model.number="draft.y" type="number" min="0" :max="board.short" step="1" data-testid="knot-y" :disabled="!editable" />
        </label>
        <label class="field"><span>硬节长（沿长边）<small>mm</small></span>
          <input v-model.number="draft.width" type="number" min="1" :max="board.length" step="1" data-testid="knot-width" :disabled="!editable" />
        </label>
        <label class="field"><span>硬节宽（沿短边）<small>mm</small></span>
          <input v-model.number="draft.height" type="number" min="1" :max="board.short" step="1" data-testid="knot-height" :disabled="!editable" />
        </label>
      </div>
      <label class="field knot-note-field"><span>量测备注</span>
        <input v-model="draft.note" data-testid="knot-note" placeholder="节疤位置、裂纹、翻面方向等" :disabled="!editable" />
      </label>
      <p v-if="error" class="feedback" role="alert" data-testid="knot-error">{{ error }}</p>
      <p v-if="notice && !error" class="knot-notice" role="status">{{ notice }}</p>
      <div class="actions action-row knot-actions">
        <AppButton v-if="editable" primary type="submit" data-testid="knot-save">{{ editingId ? '保存更正硬节' : '登记硬节' }}</AppButton>
        <AppButton v-if="editable && editingId" @click="resetForm">取消更正</AppButton>
        <AppButton v-if="editable" @click="loadDemo" data-testid="knot-demo">载入示例硬节</AppButton>
        <small v-if="!editable">切换到「录入员」身份后可登记或更正硬节。</small>
      </div>
    </form>

    <div class="knot-list" data-testid="knot-list">
      <h3>本板硬节台账（{{ knots.length }}）</h3>
      <p v-if="!knots.length" class="empty knot-empty">本板还没有登记硬节。</p>
      <ul v-else>
        <li v-for="knot in knots" :key="knot.id" class="knot-row" :class="{ highlighted: highlightKnotId === knot.id }"
          data-testid="knot-row" :data-knot-id="knot.id">
          <div class="knot-row-main">
            <StatusPill :tone="knot.face === 'A' ? 'good' : 'warn'">{{ knot.face }} 面</StatusPill>
            <strong>{{ knot.label }}</strong>
            <span class="knot-coords">登记 ({{ knot.x }}, {{ knot.y }}) · {{ knot.width }}×{{ knot.height }} mm</span>
            <span v-if="knot.face === 'B'" class="knot-converted">→ 排版换算 ({{ Math.round(converted(knot).x) }}, {{ Math.round(converted(knot).y) }})</span>
            <span v-if="(knot.revision || 1) > 1" class="knot-revision">已更正 {{ knot.revision - 1 }} 次</span>
            <p v-if="knot.note" class="knot-note-text">{{ knot.note }}</p>
          </div>
          <div v-if="editable" class="knot-row-actions">
            <AppButton class="small-button" :data-testid="'knot-edit-' + knot.id" @click="edit(knot)">更正</AppButton>
            <AppButton class="small-button" :data-testid="'knot-remove-' + knot.id"
              @click="remove(knot)">{{ confirmingId === knot.id ? '确认删除' : '删除' }}</AppButton>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.knot-panel h2 { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.knot-board-tag { font: 600 12px var(--code); color: var(--accent); }
.knot-rule { font-size: 13px; }
.knot-rule code { font-family: var(--code); background: var(--panel-strong); padding: 1px 5px; border-radius: 2px; font-size: 12px; }
.knot-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.knot-face-field small { min-height: 16px; }
.knot-note-field { margin-top: 13px; }
.knot-notice { margin: 12px 0 0; font-size: 13px; color: var(--good); }
.knot-actions { margin-top: 14px; }
.knot-list { margin-top: 20px; border-top: 1px solid var(--line); padding-top: 14px; }
.knot-list h3 { margin-bottom: 10px; }
.knot-empty { padding: 16px; font-size: 13px; }
.knot-list ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.knot-row { display: flex; justify-content: space-between; gap: 12px; align-items: start; border: 1px solid var(--line); background: var(--bg); padding: 10px 12px; }
.knot-row.highlighted { border-color: var(--warn); box-shadow: 0 0 0 2px color-mix(in oklch, var(--warn), transparent 65%); }
.knot-row-main { display: grid; gap: 4px; min-width: 0; }
.knot-row-main strong { font-size: 14px; }
.knot-coords, .knot-converted, .knot-revision { font: 500 12px var(--code); color: var(--muted); }
.knot-converted { color: var(--accent); font-weight: 600; }
.knot-revision { color: var(--warn); }
.knot-note-text { margin: 2px 0 0; font-size: 12px; }
.knot-row-actions { display: flex; gap: 6px; flex-shrink: 0; }
.knot-row-actions .small-button { min-height: 31px; padding-inline: 9px !important; font-size: 12px !important; }
@media (max-width: 900px) { .knot-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .knot-fields { grid-template-columns: 1fr; } .knot-row { flex-direction: column; } }
</style>
