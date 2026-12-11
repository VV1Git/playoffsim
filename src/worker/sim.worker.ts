// Web Worker: runs the Monte Carlo, standings and clinch math off the UI thread (Comlink).
import * as Comlink from 'comlink'
import type { SimWorkerApi } from './api'
import { runSimulation } from '../engine/simulate'
import { seedLeague } from '../engine/seeding'
import { decidedResults } from '../engine/resolve'
import { eloMarginFor, ratings } from '../engine/elo'
import { computeClinch } from '../engine/clinch'

const api: SimWorkerApi = {
  async simulate(input, onProgress) {
    try {
      return runSimulation(input, onProgress ? (f) => void onProgress(f) : undefined)
    } finally {
      // Free the MessagePort behind the proxied callback.
      const release = (onProgress as unknown as Record<symbol, (() => void) | undefined>)?.[Comlink.releaseProxy]
      if (typeof release === 'function') release.call(onProgress)
    }
  },
  async currentStandings(season, scenario) {
    // Same generated margins for picked-winner games as the simulator uses.
    return seedLeague(decidedResults(season, scenario, eloMarginFor(ratings(season, scenario))), { explain: true })
  },
  async clinch(season, _odds, scenario, sim) {
    return computeClinch(season, scenario, sim)
  },
}

Comlink.expose(api)
