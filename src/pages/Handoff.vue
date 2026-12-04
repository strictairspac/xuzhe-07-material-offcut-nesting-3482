<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { scenarios } from '../domain/controls'
import { boardById } from '../domain/knots'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import OrderCard from '../components/OrderCard.vue'
import BoardPlot from '../components/BoardPlot.vue'
import type { HandoffOrder } from '../core/types'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const relayoutError = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const order = computed(() => app.state.orders.find(item => item.runId === run.value?.id))
const selectedOrderId = ref('')
const ledger = computed(() => app.state.orders)
const stoppedCount = computed(() => app.state.orders.filter(item => item.status === 'stopped').length)
const activeBoard = computed(() => {
  const boardId = order.value?.boardId ?? run.value?.boardId ?? scenarios.find(s => s.name === run.value?.scenario)?.boardId
  return boardById(boardId)
})
const boardKnots = computed(() => app.state.knots.filter(knot => !activeBoard.value || knot.boardId === activeBoard.value.id))
const replacementOfOrder = computed(() => order.value?.replacementId
  ? app.state.orders.find(item => item.id === order.value?.replacementId)
  : undefined)

function choose(id: string) {
  selected.value = id
  selectedOrderId.value = ''
  note.value = ''
  error.value = ''
  relayoutError.value = ''
}

function chooseOrder(target: HandoffOrder) {
  selectedOrderId.value = target.id
  selected.value = target.runId
  error.value = ''
  relayoutError.value = ''
}

function issue() {
  if (!run.value) return
  error.value = workspace.issueOrder(run.value.id, note.value)
  if (!error.value) {
    const created = app.state.orders.find(item => item.runId === run.value?.id)
    if (created) selectedOrderId.value = created.id
    note.value = ''
  }
}

function relayout(target: HandoffOrder) {
  relayoutError.value = workspace.relayoutOrder(target.id)
  if (relayoutError.value) return
  const refreshed = app.state.orders.find(item => item.id === target.id)
  if (refreshed?.replacementRunId) {
    selected.value = refreshed.replacementRunId
    selectedOrderId.value = refreshed.replacementId ?? ''
  }
}

function exportCurrent() {
  if (run.value) exportHandoff(run.value, order.value ?? null, app.state.knots)
}
</script>

<template>
  <main data-testid="handoff-page">
    <SectionHead :title="meta.modules[3]" hint="签发交接单时按最新硬节核对：碰到新硬节的单停用并可查挡路硬节，其他单照常开料；停用单从原选件另排，替代单重试不重复发。" />
    <div v-if="run" class="work-grid handoff-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id"
            data-testid="run-choice" :data-run-id="row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>

        <section class="panel">
          <div class="actions"><h2>交接单台账</h2>
            <StatusPill :tone="stoppedCount ? 'warn' : 'good'">{{ ledger.length }} 单 · {{ stoppedCount }} 停用</StatusPill>
          </div>
          <p v-if="!ledger.length" class="empty ledger-empty">还没有交接单。在右侧选择演算记录并由复核员签发。</p>
          <ul v-else class="order-ledger" data-testid="order-ledger">
            <li v-for="item in ledger" :key="item.id">
              <button type="button" class="ledger-row" :class="{ pressed: order?.id === item.id || selectedOrderId === item.id }"
                :data-testid="'ledger-order-' + item.id" @click="chooseOrder(item)">
                <span class="ledger-code">{{ item.code }}</span>
                <StatusPill :tone="item.status === 'stopped' ? 'warn' : 'good'">{{ item.status === 'stopped' ? '停用' : '开料' }}</StatusPill>
                <small>{{ item.kind === 'replacement' ? '替代单' : '原单' }} · {{ item.scenario }}</small>
                <small>{{ rowTime(item.at) }}</small>
              </button>
            </li>
          </ul>
        </section>

        <section class="panel">
          <div class="actions"><h2>交接凭证</h2>
            <StatusPill v-if="order" :tone="order.status === 'stopped' ? 'warn' : 'good'">{{ order.status === 'stopped' ? '已停用' : '已签发 · 正常开料' }}</StatusPill>
            <StatusPill v-else neutral>待签发</StatusPill>
            <AppButton class="export-inline" :disabled="!order || app.state.role === 'reader'" data-testid="export-button" @click="exportCurrent">导出凭证</AppButton>
          </div>

          <OrderCard v-if="order" :order="order" :knots="app.state.knots" :replacement="replacementOfOrder"
            :can-act="app.state.role !== 'reader'"
            @relayout="relayout" @view-replacement="id => { selected = id; selectedOrderId = app.state.orders.find(o => o.runId === id)?.id ?? '' }" />

          <template v-else>
            <label class="field"><span>交接说明</span>
              <textarea v-model="note" rows="3" data-testid="issue-note" :disabled="app.state.role !== 'reviewer'" placeholder="首件顺序、留白位置与板锯工位注意事项" /></label>
            <div class="actions action-row">
              <AppButton primary :disabled="app.state.role !== 'reviewer'" data-testid="issue-button" @click="issue">签发交接单</AppButton>
            </div>
            <p v-if="error" class="feedback" role="alert" data-testid="issue-error">{{ error }}</p>
            <p v-if="app.state.role !== 'reviewer'" class="role-hint">请切换到复核员后签发；录入员可在余板试排页登记硬节与运行演算。</p>
          </template>
          <p v-if="relayoutError" class="feedback" role="alert" data-testid="relayout-error">{{ relayoutError }}</p>
        </section>
      </div>
      <div class="result-stack">
        <section class="panel board-panel">
          <div class="actions board-panel-head"><h2>该演算板面坐标</h2>
            <StatusPill :tone="boardKnots.length ? 'warn' : 'neutral'">{{ boardKnots.length }} 枚硬节</StatusPill>
          </div>
          <BoardPlot :length="Number(run.parameters.width) || 0" :short="Number(run.parameters.height) || 0"
            :trim="Number(run.parameters.trim) || 0" :layout="run.result.layout" :knots="boardKnots"
            :collisions="order?.collisions ?? []" />
        </section>
        <ResultPanel :result="run.result" />
      </div>
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>

<style scoped>
.handoff-grid { grid-template-columns: minmax(270px, .85fr) minmax(0, 1.15fr); }
.export-inline { margin-left: auto; min-height: 34px; padding-inline: 12px !important; font-size: 13px !important; }
.role-hint { margin: 10px 0 0; font-size: 13px; color: var(--muted); }
.ledger-empty { padding: 16px; font-size: 13px; }
.order-ledger { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 6px; }
.ledger-row { width: 100%; display: grid; grid-template-columns: auto auto 1fr auto; gap: 8px; align-items: center; text-align: left;
  padding: 9px 11px; background: var(--bg); border: 1px solid var(--line); color: var(--fg); }
.ledger-row.pressed { border-color: var(--accent); border-left: 4px solid var(--accent); padding-left: 8px; background: var(--panel-strong); }
.ledger-code { font: 600 12px var(--code); }
.ledger-row small { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 980px) { .handoff-grid { grid-template-columns: minmax(0, 1fr); } .export-inline { margin-left: 0; } }
</style>
