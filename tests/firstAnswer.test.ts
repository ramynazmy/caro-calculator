/**
 * Asking two bill readers and taking the first answer.
 *
 * The rule under test is about time, so these use real (short) delays: a
 * reader that is slow must not hold up one that is fast, and a reader that
 * fails must hand over at once rather than when its head start runs out.
 */
import { firstAnswer } from '../src/lib/firstAnswer'

let failed = 0
function eq(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, want ${JSON.stringify(want)}`}`)
}
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) failed++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  ' + detail}`)
}

/** A reader that answers, or fails, after `ms`, and records what happened to it. */
function reader(log: string[], name: string, ms: number, fail?: unknown) {
  return (signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      log.push(`${name} asked`)
      const timer = setTimeout(() => (fail === undefined ? resolve(name) : reject(fail)), ms)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        log.push(`${name} stopped`)
        reject(new DOMException('stopped', 'AbortError'))
      })
    })
}
const retry = { status: 503 }
const fatal = { status: 403 }
const moveOn = (error: unknown) => (error as { status?: number }).status === 503
const never = new AbortController().signal
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function outcome<T>(p: Promise<T>) {
  const t0 = Date.now()
  try {
    return { answer: await p, ms: Date.now() - t0 }
  } catch (error) {
    return { error, ms: Date.now() - t0 }
  }
}

async function main() {
  console.log('--- the best reader is fast ---')
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 20), reader(log, 'spare', 20)], { headStartMs: 200, signal: never, moveOn }))
    eq('its answer is used', r.answer, 'best')
    eq('and the spare is never asked', log, ['best asked'])
  }

  console.log('--- the best reader is slow ---')
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 2000), reader(log, 'spare', 30)], { headStartMs: 100, signal: never, moveOn }))
    eq('the spare answers', r.answer, 'spare')
    ok('soon after the head start, not after the slow one', r.ms >= 100 && r.ms < 600, `${r.ms} ms`)
    eq('and the slow one is told to stop', log, ['best asked', 'spare asked', 'best stopped'])
  }
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 150), reader(log, 'spare', 2000)], { headStartMs: 60, signal: never, moveOn }))
    eq('a best reader that answers late still wins over a slower spare', r.answer, 'best')
    eq('and the spare is told to stop', log, ['best asked', 'spare asked', 'spare stopped'])
  }

  console.log('--- the best reader fails ---')
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 20, retry), reader(log, 'spare', 20)], { headStartMs: 2000, signal: never, moveOn }))
    eq('overloaded: the spare answers', r.answer, 'spare')
    ok('at once, with no wait for the head start', r.ms < 600, `${r.ms} ms`)
  }
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 20, fatal), reader(log, 'spare', 20)], { headStartMs: 2000, signal: never, moveOn }))
    eq('refused: that is the result', r.error, fatal)
    eq('and the spare is not asked', log, ['best asked'])
  }
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 20, retry), reader(log, 'spare', 20, retry)], { headStartMs: 2000, signal: never, moveOn }))
    eq('both overloaded: the last failure is the result', r.error, retry)
    eq('after both were asked', log, ['best asked', 'spare asked'])
  }
  {
    const log: string[] = []
    const r = await outcome(firstAnswer([reader(log, 'best', 200, fatal), reader(log, 'spare', 300)], { headStartMs: 50, signal: never, moveOn }))
    eq('a refusal does not cancel a spare that is already reading', r.answer, 'spare')
  }

  console.log('--- the person cancels ---')
  {
    const log: string[] = []
    const cancel = new AbortController()
    const pending = outcome(firstAnswer([reader(log, 'best', 2000), reader(log, 'spare', 2000)], { headStartMs: 50, signal: cancel.signal, moveOn }))
    await wait(120)
    cancel.abort()
    const r = await pending
    eq('the scan stops with a cancel', (r.error as Error).name, 'AbortError')
    ok('at once', r.ms < 600, `${r.ms} ms`)
    eq('and both readers are told to stop', log.filter((l) => l.endsWith('stopped')).sort(), ['best stopped', 'spare stopped'])
  }
  {
    const log: string[] = []
    const cancel = new AbortController()
    cancel.abort()
    const r = await outcome(firstAnswer([reader(log, 'best', 20)], { headStartMs: 50, signal: cancel.signal, moveOn }))
    eq('cancelled before the start: nobody is asked', [(r.error as Error).name, log], ['AbortError', []])
  }
  {
    const r = await outcome(firstAnswer<string>([], { headStartMs: 50, signal: never, moveOn }))
    ok('no readers at all fails and does not hang', r.error !== undefined)
  }

  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILURES`)
}

void main()
