import type { Handoff, HandoffOrder, Knot, Snapshot } from './types'
import { meta } from './workspace'

export function downloadJson(filename: string, payload: unknown) {
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: filename,
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportHandoff(run: Snapshot, handoff?: Handoff | HandoffOrder | null, knots: Knot[] = []) {
  const order = handoff && 'status' in handoff ? (handoff as HandoffOrder) : undefined
  downloadJson(
    meta.slug + '-' + run.id.slice(0, 8) + (order ? '-' + order.code.slice(-4) : '') + '.json',
    {
      workspace: meta.title,
      exportedAt: new Date().toISOString(),
      run,
      handoff: handoff ?? null,
      order: order ?? null,
      knots,
    },
  )
}
