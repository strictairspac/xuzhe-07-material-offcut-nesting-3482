<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { meta } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { boardById } from '../domain/knots'
import { useWorkspace, workspace } from '../store'
import FieldInput from '../components/FieldInput.vue'
import ResultPanel from '../components/ResultPanel.vue'
import ScenarioPicker from '../components/ScenarioPicker.vue'
import SectionHead from '../components/SectionHead.vue'
import KnotPanel from '../components/KnotPanel.vue'
import BoardPlot from '../components/BoardPlot.vue'

const app = useWorkspace()
const route = useRoute()
const scenarioIndex = ref(0)
const values = ref({ ...scenarios[0].values })
const excluded = ref<string[]>([])
const error = ref('')
const highlightKnotId = ref('')
const run = computed(() => app.state.runs[0])
const activeScenario = computed(() => scenarios[scenarioIndex.value])
const activeBoard = computed(() => boardById(activeScenario.value.boardId) ?? {
  id: activeScenario.value.boardId ?? 'BOARD',
  name: `${activeScenario.value.name} · ${values.value.width} × ${values.value.height}`,
  length: Number(values.value.width) || 0,
  short: Number(values.value.height) || 0,
})
const boardKnots = computed(() => app.state.knots.filter(knot => knot.boardId === activeBoard.value.id))
const boardLayout = computed(() => {
  const current = run.value
  if (!current?.result.layout) return undefined
  if (current.boardId && current.boardId !== activeBoard.value.id) return undefined
  if (!current.boardId && current.scenario !== activeScenario.value.name) return undefined
  return current.result.layout
})

function choose(index: number) {
  scenarioIndex.value = index
  values.value = { ...scenarios[index].values }
  error.value = ''
}
function toggle(id: string) {
  excluded.value = excluded.value.includes(id) ? excluded.value.filter(value => value !== id) : [...excluded.value, id]
}
function submit() {
  const selected = app.state.items.filter(item => !excluded.value.includes(item.id)).map(item => item.id)
  error.value = workspace.run(values.value, scenarios[scenarioIndex.value].name, selected)
}

function applyKnotQuery() {
  const knotId = typeof route.query.knot === 'string' ? route.query.knot : ''
  highlightKnotId.value = knotId
  if (!knotId) return
  const knot = app.state.knots.find(item => item.id === knotId)
  if (!knot) return
  const index = scenarios.findIndex(scenario => scenario.boardId === knot.boardId)
  if (index >= 0 && index !== scenarioIndex.value) choose(index)
}

watch(() => route.query.knot, applyKnotQuery, { immediate: true })
</script>

<template>
  <main data-testid="workbench-page">
    <SectionHead :title="meta.modules[2]" hint="按测量面登记硬节，试排零件与贯穿锯缝同时避让两面硬节，再生成可以复核的结果。" />
    <div class="work-grid">
      <div class="work-col">
        <form class="panel" novalidate @submit.prevent="submit">
          <h2>演算方案</h2><ScenarioPicker :active="scenarioIndex" @choose="choose" />
          <div class="form-grid compact">
            <FieldInput v-for="field in controls" :key="field.key" :field="field" :value="values[field.key] ?? ''"
              @change="values[field.key] = $event" />
          </div>
          <fieldset class="checklist"><legend>输入记录</legend>
            <label v-for="item in app.state.items" :key="item.id"><input type="checkbox" :checked="!excluded.includes(item.id)" @change="toggle(item.id)" />{{ item.name }}</label>
          </fieldset>
          <div class="actions">
            <AppButton primary type="submit" data-testid="run-calculate" :disabled="app.state.role === 'reader'">{{ meta.action }}</AppButton>
            <RouterLink v-if="run" class="app-link" to="/handoff">转到{{ meta.modules[3] }}</RouterLink>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
        </form>
        <KnotPanel :board="activeBoard" :knots="boardKnots" :editable="app.state.role === 'operator'"
          :highlight-knot-id="highlightKnotId"
          :on-save="workspace.saveKnot" :on-remove="workspace.removeKnot" :on-demo="workspace.loadDemoKnots" />
      </div>
      <div class="result-stack">
        <section class="panel board-panel">
          <div class="actions board-panel-head">
            <h2>板面坐标与硬节避让</h2>
            <StatusPill :tone="boardKnots.length ? 'warn' : 'neutral'">{{ boardKnots.length }} 枚硬节 · {{ activeBoard.id }}</StatusPill>
          </div>
          <BoardPlot :length="Number(values.width) || activeBoard.length" :short="Number(values.height) || activeBoard.short"
            :trim="Number(values.trim) || 0" :layout="boardLayout" :knots="boardKnots"
            :highlight-knot-id="highlightKnotId" />
        </section>
        <ResultPanel v-if="run" :result="run.result" />
        <section v-else class="panel"><h2>等待演算</h2><p>{{ meta.method }}</p></section>
      </div>
    </div>
  </main>
</template>
