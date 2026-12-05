import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { importResearchGraph } from '../src/graph/import-research'

const here = dirname(fileURLToPath(import.meta.url))
const input = resolve(here, '../../../research/turkish-graph/graph.json')
const output = resolve(here, '../seed/tr-cefr.v1.json')

const raw: unknown = JSON.parse(readFileSync(input, 'utf8'))
const graph = importResearchGraph(raw, { subject: 'turkish', targetLanguage: 'tr', version: 1 })

mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, `${JSON.stringify(graph, null, 2)}\n`)
console.log(`wrote ${graph.nodes.length} nodes to ${output}`)
