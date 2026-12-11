// Downloads real NFL seasons from ESPN into tests/fixtures/season-YEAR.json for the rules replay tests.
// Usage: npx tsx tests/fixtures/fetch-espn.ts 2022 2023 2024 2025
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

interface FixtureGame { gameId: string; week: number; home: string; away: string; homeScore: number; awayScore: number }

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard'

async function week(year: number, type: number, w: number): Promise<FixtureGame[]> {
  const r = await fetch(`${BASE}?seasontype=${type}&week=${w}&dates=${year}`)
  if (!r.ok) throw new Error(`ESPN ${year} t${type} w${w}: ${r.status}`)
  const d = (await r.json()) as any
  const out: FixtureGame[] = []
  for (const e of d.events ?? []) {
    const c = e.competitions[0]
    if (c.status?.type?.name !== 'STATUS_FINAL') continue
    if (e.season?.year !== year || e.season?.type !== type) continue
    const home = c.competitors.find((x: any) => x.homeAway === 'home')
    const away = c.competitors.find((x: any) => x.homeAway === 'away')
    out.push({ gameId: e.id, week: w, home: home.team.abbreviation, away: away.team.abbreviation, homeScore: Number(home.score), awayScore: Number(away.score) })
  }
  return out
}

async function main() {
  const dir = dirname(fileURLToPath(import.meta.url))
  for (const y of process.argv.slice(2).map(Number)) {
    const regular: FixtureGame[] = []
    for (let w = 1; w <= 18; w++) regular.push(...(await week(y, 2, w)))
    const postseason: FixtureGame[] = []
    for (const w of [1, 2, 3, 5]) postseason.push(...(await week(y, 3, w)))
    writeFileSync(join(dir, `season-${y}.json`), JSON.stringify({ season: y, regular, postseason }))
    console.log(y, regular.length, 'regular', postseason.length, 'postseason')
  }
}
main()
