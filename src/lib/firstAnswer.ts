/**
 * Ask several sources the same question and take the first answer.
 *
 * They are listed best first, and the best one gets a head start. If it has
 * not answered when the head start is over, the next is asked *as well*, not
 * instead: the first keeps running, and whichever answers first wins.
 *
 * Why not one after the other: a source can accept a question and then sit on
 * it. Waiting out its whole time limit before trying the next made a bill scan
 * take over a minute on a day when the second source answered in five seconds.
 */

export interface FirstAnswerOptions {
  /** How long each source is given alone before the next one is asked too. */
  headStartMs: number
  /** The person cancelling. Stops everything and rejects with an AbortError. */
  signal: AbortSignal
  /**
   * Is this a failure of that one source, so the next is worth asking now?
   * Anything else is taken as final once nothing is still running.
   */
  moveOn: (error: unknown) => boolean
}

export function firstAnswer<T>(
  asks: Array<(signal: AbortSignal) => Promise<T>>,
  { headStartMs, signal, moveOn }: FirstAnswerOptions,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const running = new Set<AbortController>()
    let next = 0
    let settled = false
    let lastError: unknown = new Error('Nothing to ask')
    let timer: ReturnType<typeof setTimeout> | undefined

    function settle(finish: () => void) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onCancel)
      finish()
      // Whoever is still working is told to stop; their answer is not needed.
      for (const controller of running) controller.abort()
    }

    function onCancel() {
      settle(() => reject(new DOMException('Cancelled', 'AbortError')))
    }

    function askNext() {
      if (settled || next >= asks.length) return
      const ask = asks[next++]
      const controller = new AbortController()
      running.add(controller)

      clearTimeout(timer)
      if (next < asks.length) timer = setTimeout(askNext, headStartMs)

      ask(controller.signal).then(
        (answer) => {
          running.delete(controller)
          settle(() => resolve(answer))
        },
        (error) => {
          running.delete(controller)
          if (settled) return
          lastError = error
          // This source is out; do not wait for the head start to end.
          if (moveOn(error) && next < asks.length) askNext()
          else if (running.size === 0) settle(() => reject(lastError))
        },
      )
    }

    if (signal.aborted) return onCancel()
    signal.addEventListener('abort', onCancel)
    if (asks.length === 0) return settle(() => reject(lastError))
    askNext()
  })
}
