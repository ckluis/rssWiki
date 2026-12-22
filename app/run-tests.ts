// Real test executor: remix/test only REGISTERS suites on import;
// plain node --test never runs them. This imports the suites and runs every
// registered test fn, reporting assertion results for real.
import { globSync } from 'node:fs'

let files = [...new Set(process.argv.slice(2).flatMap((p) => globSync(p)))].sort()
if (files.length === 0) throw new Error('no test files matched')
for (let f of files) {
  await import(f.startsWith('.') ? f : `./${f}`)
}
let suites = (globalThis as unknown as { __testSuites: Array<{ name: string; tests: Array<{ name: string; fn: () => unknown }> }> }).__testSuites ?? []
let pass = 0
let fail = 0
for (let s of suites) {
  for (let t of s.tests) {
    try {
      await t.fn()
      pass++
    } catch (e) {
      fail++
      console.log(`FAIL ${s.name} > ${t.name}\n  ${(e as Error).message?.split('\n')[0]}`)
    }
  }
}
console.log(`\nreal: ${pass} pass, ${fail} fail across ${suites.length} suites`)
process.exit(fail > 0 ? 1 : 0)
