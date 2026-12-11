// Main-thread access to the simulation worker.
// Three worker instances: one for the Monte Carlo (cancellable), one for standings so they never
// wait behind a long simulation, and one for the clinch solver (also cancellable: it can take a
// few seconds and a newer request makes the running one stale).
import * as Comlink from 'comlink'
import type { SimWorkerApi } from './api'

interface Slot {
  worker: Worker
  remote: Comlink.Remote<SimWorkerApi>
  pending: Set<(e: Error) => void>
}

/** Rejection reason for a simulate() call that was cancelled or superseded. */
export class SimCancelledError extends Error {
  constructor() {
    super('simulation cancelled')
    this.name = 'SimCancelledError'
  }
}

export const isSimCancelled = (e: unknown): boolean => e instanceof Error && e.name === 'SimCancelledError'

function spawn(): Slot {
  const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module', name: 'playoffsim' })
  return { worker, remote: Comlink.wrap<SimWorkerApi>(worker), pending: new Set() }
}

let simSlot: Slot | null = null
let auxSlot: Slot | null = null
let clinchSlot: Slot | null = null
let facade: SimWorkerApi | null = null

function call<T>(slot: Slot, run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = (e: Error) => reject(e)
    slot.pending.add(cancel)
    run().then(resolve, reject).finally(() => slot.pending.delete(cancel))
  })
}

function kill(slot: Slot | null) {
  if (!slot) return
  slot.worker.terminate()
  for (const cancel of slot.pending) cancel(new SimCancelledError())
  slot.pending.clear()
}

/**
 * Stops any running simulation immediately (terminates its worker). Pending simulate()
 * promises reject with SimCancelledError. The next simulate() call starts a fresh worker.
 */
export function cancelSimulation(): void {
  kill(simSlot)
  simSlot = null
}

/** Terminates all workers (e.g. on page unload or in tests). */
export function disposeSimWorker(): void {
  cancelSimulation()
  kill(auxSlot)
  auxSlot = null
  kill(clinchSlot)
  clinchSlot = null
}

/**
 * Singleton API. Plain callbacks are fine for `onProgress` (wrapped with Comlink.proxy here).
 * Tip: call cancelSimulation() before starting a new simulate() so stale runs don't queue up.
 */
export function getSimWorker(): SimWorkerApi {
  if (facade) return facade
  facade = {
    simulate(input, onProgress) {
      if (!simSlot) simSlot = spawn()
      const slot = simSlot
      return call(slot, () => slot.remote.simulate(input, onProgress ? Comlink.proxy(onProgress) : undefined))
    },
    currentStandings(season, scenario) {
      if (!auxSlot) auxSlot = spawn()
      const slot = auxSlot
      return call(slot, () => slot.remote.currentStandings(season, scenario))
    },
    clinch(season, odds, scenario, sim) {
      // a clinch run still in progress is for an older scenario: drop it
      if (clinchSlot && clinchSlot.pending.size > 0) { kill(clinchSlot); clinchSlot = null }
      if (!clinchSlot) clinchSlot = spawn()
      const slot = clinchSlot
      return call(slot, () => slot.remote.clinch(season, odds, scenario, sim))
    },
  }
  return facade
}
