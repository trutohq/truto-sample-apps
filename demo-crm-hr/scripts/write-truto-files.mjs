// Writes the Truto integration and unified mapping files to truto/.
// `npm test` fails when the files there differ from what this writes.

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { INTEGRATIONS, integrationFile, mappingFile } from '../src/truto-files.mjs'

export function trutoFiles() {
  const files = {}
  for (const [api, meta] of Object.entries(INTEGRATIONS)) {
    files[`${meta.name}.json`] = integrationFile(api)
    files[`${meta.name}.${meta.unifiedModel}.mappings.json`] = mappingFile(api)
  }
  return files
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = fileURLToPath(new URL('../truto/', import.meta.url))
  for (const [name, content] of Object.entries(trutoFiles())) {
    writeFileSync(dir + name, `${JSON.stringify(content, null, 2)}\n`)
    console.log(`wrote truto/${name}`)
  }
}
