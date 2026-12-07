import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const project = resolve(import.meta.dirname, '..')
const storage = resolve(project, 'storage')
const control = resolve(storage, 'server-control.json')

function readState() {
  if (!existsSync(control)) return
  const state = JSON.parse(readFileSync(control, 'utf8'))
  if (!Number.isInteger(state.pid) || state.pid < 1 ||
      !Number.isInteger(state.port) || state.port < 1024 || state.port > 65535 ||
      typeof state.nonce !== 'string' || !/^[a-f0-9-]{36}$/.test(state.nonce)) {
    throw new Error('Invalid Imagine control record')
  }
  return state
}

function running(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

const address = state => 'http://127.0.0.1:' + state.port
async function healthy(state) {
  try {
    const res = await fetch(address(state) + '/api/health', { signal: AbortSignal.timeout(800) })
    return res.ok && (await res.json()).status === 'ok'
  } catch {
    return false
  }
}

async function start() {
  const previous = readState()
  if (previous && running(previous.pid)) {
    if (await healthy(previous)) {
      console.log('Imagine is running at ' + address(previous))
      return
    }
    throw new Error('An Imagine process is already starting or shutting down')
  }
  if (!existsSync(resolve(project, 'apps/web/dist/index.html'))) {
    throw new Error('Web build is missing. Run npm run build from the project directory.')
  }

  const fd = openSync(resolve(storage, 'startup.log'), 'w')
  let child
  try {
    child = spawn(process.execPath, ['--env-file-if-exists=.env', 'scripts/run.mjs'], {
      cwd: project, detached: true, windowsHide: true, stdio: ['ignore', fd, fd]
    })
  } finally {
    closeSync(fd)
  }

  let failure
  child.once('error', error => { failure = error })
  child.unref()
  for (let attempt = 0; attempt < 40; attempt++) {
    if (failure) throw failure
    if (child.exitCode !== null) throw new Error('Imagine exited during startup. See storage/startup.log.')
    const state = readState()
    if (state?.pid === child.pid && await healthy(state)) {
      console.log('Imagine is running at ' + address(state))
      return
    }
    await delay(250)
  }
  throw new Error('Imagine did not report healthy. See storage/startup.log.')
}

async function stop() {
  const state = readState()
  if (state && running(state.pid)) {
    writeFileSync(resolve(storage, 'stop-' + state.nonce), 'stop')
    for (let attempt = 0; attempt < 120 && running(state.pid); attempt++) await delay(250)
    if (running(state.pid)) throw new Error('Imagine is still stopping. See storage/imagine.log.')
  }
  console.log('Imagine is stopped.')
}

try {
  switch (process.argv[2]) {
    case 'start': await start(); break
    case 'stop': await stop(); break
    default:
      console.error('Usage: scripts\\Imagine.cmd start|stop')
      process.exitCode = 2
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
