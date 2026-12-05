// Prints a fresh learner's Turkish roadmap and today's session plan from the seed graph.
// Usage: pnpm demo [targetLevel] [minutes]   e.g. pnpm demo A2 20
import { readFileSync } from 'node:fs'
import { buildRoadmap, composeSession, validateGraph } from '../src/index'

const [targetLevel = 'A2', minutesArg = '20'] = process.argv.slice(2)
const raw: unknown = JSON.parse(readFileSync(new URL('../seed/tr-cefr.v1.json', import.meta.url), 'utf8'))
const result = validateGraph(raw)
if (!result.ok) throw new Error(`Seed graph invalid: ${JSON.stringify(result.issues)}`)
const graph = result.graph

const roadmap = buildRoadmap(graph, { mastered: new Set(), learning: new Set() }, { targetLevel })
const title = (id: string) => graph.nodes.find(n => n.id === id)?.title.en ?? id

console.log(`Turkish → ${targetLevel}: ${roadmap.length} nodes, ${roadmap.filter(e => e.status === 'available').length} available now\n`)
console.log('First 10 roadmap steps:')
for (const e of roadmap.slice(0, 10)) console.log(`  [${e.status.padEnd(9)}] ${e.level}  ${title(e.nodeId)}`)

const plan = composeSession({ minutes: Number(minutesArg), due: [], roadmap, weakNodeIds: [], graph })
console.log(`\nToday's ${minutesArg}-minute session:`)
if (plan.empty) console.log(`  (nothing to do: ${plan.empty})`)
for (const step of plan.steps) {
  const ids = 'nodeIds' in step ? step.nodeIds : 'nodeId' in step ? [step.nodeId] : step.cardIds
  console.log(`  ${step.kind.padEnd(8)} ${step.minutes} min  ${ids.map(title).join(' · ')}`)
}
