import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('./scripts/update.ts', import.meta.url))

let child: ChildProcess | null = null
let again = false
let running = false

/** Minutes between feed checks. 0 turns the timer off. */
export function updateMinutes(value = process.env.RSSWIKI_UPDATE_MINUTES): number {
  if (value === undefined || value.trim() === '') return 60
  let n = Number(value)
  if (!Number.isFinite(n) || n < 0) throw new Error(`RSSWIKI_UPDATE_MINUTES must be a number of minutes, or 0 for off. Got "${value}".`)
  return n
}

/**
 * Runs one update in its own process, so reading a few hundred articles never
 * slows a page down. A call during a run queues one more run after it.
 */
export function runUpdate(olderThanMinutes = 0): void {
  if (!running) return
  if (child) {
    again = true
    return
  }
  child = spawn(process.execPath, ['--import', 'remix/node-tsx', SCRIPT, `--older-than=${olderThanMinutes}`], { stdio: 'inherit' })
  let done = () => {
    child = null
    if (again && running) {
      again = false
      runUpdate(updateMinutes() * 0.9)
    }
  }
  child.once('exit', done)
  child.once('error', (error) => {
    console.error('update failed to start:', error)
    done()
  })
}

/** Starts the timer. Returns a function that stops it and any running update. */
export function startUpdates(): () => void {
  let minutes = updateMinutes()
  running = true
  let timer: NodeJS.Timeout | undefined
  if (minutes > 0) {
    // Feeds checked recently are skipped, so restarting doesn't hammer them.
    let tick = () => runUpdate(minutes * 0.9)
    timer = setInterval(tick, minutes * 60_000)
    tick()
  }
  return () => {
    running = false
    clearInterval(timer)
    child?.kill()
  }
}
