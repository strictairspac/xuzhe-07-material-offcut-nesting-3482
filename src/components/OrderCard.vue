<script setup lang="ts">
import { computed } from 'vue'
import { knotWasCorrected } from '../domain/knots'
import { rowTime } from '../core/workspace'
import type { HandoffOrder, Knot } from '../core/types'

const props = defineProps<{
  order: HandoffOrder
  knots: Knot[]
  replacement?: HandoffOrder
  busy?: boolean
  canAct?: boolean
}>()

const emit = defineEmits<{
  relayout: [order: HandoffOrder]
  viewReplacement: [runId: string]
}>()

const blockerRows = computed(() => props.order.collisions.map((collision, index) => {
  const currentKnot = props.knots.find(knot => knot.id === collision.knotId)
  return {
    key: `${collision.knotId}-${collision.targetId}-${index}`,
    collision,
    currentKnot,
    corrected: knotWasCorrected(props.order, currentKnot),
    deleted: !currentKnot,
  }
}))

const correctedAny = computed(() => blockerRows.value.some(row => row.corrected || row.deleted))
</script>

<template>
  <article class="order-card" :data-status="order.status" data-testid="order-card" :data-order-id="order.id">
    <div class="order-card-head">
      <div class="order-title">
        <strong data-testid="order-code">{{ order.code }}</strong>
        <StatusPill tone="neutral">
          {{ order.kind === 'replacement' ? '替代单' : '原始交接单' }}
        </StatusPill>
        <StatusPill :tone="order.status === 'stopped' ? 'warn' : 'good'" data-testid="order-status">
          {{ order.status === 'stopped' ? '已停用' : '正常开料' }}
        </StatusPill>
      </div>
      <small>{{ rowTime(order.at) }} · {{ order.scenario }} · 原选件 {{ order.itemIds.length }} 件</small>
    </div>

    <p v-if="order.note" class="order-note">{{ order.note }}</p>

    <div v-if="order.status === 'stopped'" class="blocker-box" data-testid="blocker-box">
      <h3>挡路硬节（{{ order.blockingKnotIds.length }} 枚 · {{ order.collisions.length }} 处冲突）</h3>
      <p class="blocker-rule">本单签发核对时碰到新补记硬节，按规则停用，不再放行开料。以下坐标均已换算到试排基准面。</p>
      <ul class="blocker-list">
        <li v-for="row in blockerRows" :key="row.key" class="blocker-item" data-testid="order-blocker" :data-knot-id="row.collision.knotId">
          <div class="blocker-head">
            <strong>{{ row.collision.knotLabel }}</strong>
            <StatusPill :tone="row.collision.face === 'A' ? 'good' : 'warn'">{{ row.collision.face }} 面 · {{ row.collision.face === 'B' ? '翻面换算' : '基准面' }}</StatusPill>
            <RouterLink class="app-link blocker-link" :to="{ path: '/workbench', query: { knot: row.collision.knotId } }">在试排页查看 →</RouterLink>
          </div>
          <p class="blocker-target">挡到：{{ row.collision.targetName }}<template v-if="row.collision.through">（贯穿整板锯缝）</template></p>
          <p class="blocker-coords">
            登记坐标 ({{ row.collision.knotSnapshot.x }}, {{ row.collision.knotSnapshot.y }})
            {{ row.collision.knotSnapshot.width }}×{{ row.collision.knotSnapshot.height }} mm
            <template v-if="row.collision.face === 'B'"> → 排版坐标 ({{ Math.round(row.collision.knotRect.x) }}, {{ Math.round(row.collision.knotRect.y) }})</template>
            ；目标矩形 ({{ Math.round(row.collision.targetRect.x) }}, {{ Math.round(row.collision.targetRect.y) }})
            {{ Math.round(row.collision.targetRect.width) }}×{{ Math.round(row.collision.targetRect.height) }} mm
          </p>
          <p v-if="row.corrected" class="blocker-corrected">该硬节之后已更正坐标或面别；旧停用单仍不重新放行，请从原选件另排。</p>
          <p v-else-if="row.deleted" class="blocker-corrected">该硬节记录已删除；本单停用结论保留。</p>
        </li>
      </ul>
      <p v-if="correctedAny" class="correction-sticky" role="note">硬节更正不会自动放行停用旧单；请使用下方「从原选件另排」生成的替代单。</p>
      <div class="actions action-row">
        <AppButton v-if="!order.replacementId" primary :disabled="busy || canAct === false" data-testid="relayout-button"
          @click="emit('relayout', order)">从原选件另排</AppButton>
        <span v-else class="replacement-done" data-testid="replacement-done">
          已按原选件生成替代单，重试不会重复发单。
          <AppButton v-if="replacement" class="small-button" data-testid="view-replacement"
            @click="emit('viewReplacement', replacement.runId)">查看替代单 {{ replacement.code }}</AppButton>
        </span>
      </div>
    </div>

    <div v-else class="order-ok">
      <p>签发时已核对两面硬节：零件与贯穿整板锯缝均无冲突，本单照常开料。</p>
      <div v-if="order.kind === 'replacement' && order.replacementOf" class="replacement-origin">
        本单为停用旧单的替代单（来源单号见台账），按原选件重新排版并避让最新硬节。
      </div>
    </div>
  </article>
</template>

<style scoped>
.order-card { border: 1px solid var(--line); background: var(--bg); padding: 14px 16px; display: grid; gap: 10px; }
.order-card[data-status='stopped'] { border-color: color-mix(in oklch, var(--warn), var(--line) 45%); }
.order-card-head { display: grid; gap: 4px; }
.order-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.order-title strong { font: 600 15px var(--code); }
.order-card-head small { font-size: 12px; }
.order-note { margin: 0; font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
.blocker-box { border-top: 1px dashed var(--line); padding-top: 12px; display: grid; gap: 10px; }
.blocker-box h3 { margin: 0; color: var(--warn); font-size: 15px; }
.blocker-rule { margin: 0; font-size: 12px; }
.blocker-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.blocker-item { border: 1px solid var(--line); background: var(--panel); padding: 10px 12px; display: grid; gap: 4px; }
.blocker-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.blocker-head strong { font-size: 13px; }
.blocker-link { font-size: 12px; margin-left: auto; }
.blocker-target, .blocker-coords { margin: 0; font-size: 12px; }
.blocker-coords { font-family: var(--code); color: var(--muted); overflow-wrap: anywhere; }
.blocker-corrected { margin: 2px 0 0; font-size: 12px; color: var(--warn); }
.correction-sticky { margin: 0; font-size: 12px; color: var(--warn); font-weight: 600; }
.replacement-done { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--good); font-weight: 600; }
.order-ok p { margin: 0; font-size: 13px; }
.replacement-origin { font-size: 12px; color: var(--muted); }
.small-button { min-height: 31px; padding-inline: 9px !important; font-size: 12px !important; }
</style>
