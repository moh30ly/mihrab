// Fetches the ayah timings and file sizes of reciters whose recordings come as one
// MP3 per surah (from mp3quran.net), so the reader can follow along ayah by ayah.
//
//   node scripts/fetch-ayah-timings.mjs
//
// Writes data/ayah-timings/<reciter id>.json: one array per surah, holding the start
// of each ayah in milliseconds and then the end of the last one (so ayah n runs from
// [n - 1] to [n]; everything before the first start is the isti‘adha and basmala).
// Also adds each surah's size in KB to data/recitation-sizes.json under the reciter's
// folder. The container Claude works in can't reach mp3quran.net, so this runs in CI
// (.github/workflows/reciter-data.yml), which commits the result.
import { readFile, writeFile, mkdir } from "node:fs/promises"

/** Keep in step with the "surah" reciters in lib/recitation.ts. */
const RECITERS = [{ id: "raad-kurdi", read: 221, folder: "https://cdn.mp3quran.net/audio/raad-kurdi/r1/" }]

const surahs = JSON.parse(await readFile("data/quran/surahs.json", "utf8"))
const pad = (n) => String(n).padStart(3, "0")

async function json(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`)
      await new Promise((ok) => setTimeout(ok, 1000 * attempt))
    }
  }
}

async function size(url) {
  const r = await fetch(url, { method: "HEAD" })
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  return Math.round(Number(r.headers.get("content-length")) / 1024)
}

await mkdir("data/ayah-timings", { recursive: true })
const sizes = JSON.parse(await readFile("data/recitation-sizes.json", "utf8"))

for (const reciter of RECITERS) {
  const timings = []
  const kb = []
  for (const s of surahs) {
    const rows = await json(`https://www.mp3quran.net/api/v3/ayat_timing?surah=${s.id}&read=${reciter.read}`)
    const byAyah = new Map(rows.filter((r) => r.ayah >= 1).map((r) => [r.ayah, r]))
    const starts = []
    for (let a = 1; a <= s.verses; a++) {
      const row = byAyah.get(a)
      if (!row) throw new Error(`${reciter.id}: no timing for ${s.id}:${a}`)
      starts.push(Math.round(row.start_time))
    }
    const end = Math.round(byAyah.get(s.verses).end_time)
    for (let i = 1; i < starts.length; i++) {
      if (starts[i] < starts[i - 1]) throw new Error(`${reciter.id}: ${s.id}:${i + 1} starts before the ayah before it`)
    }
    timings.push([...starts, end])
    kb.push(await size(`${reciter.folder}${pad(s.id)}.mp3`))
    process.stdout.write(`${reciter.id} ${s.id} `)
  }
  await writeFile(`data/ayah-timings/${reciter.id}.json`, JSON.stringify(timings) + "\n")
  sizes[reciter.folder] = kb
  console.log(`\n${reciter.id}: done`)
}

await writeFile("data/recitation-sizes.json", JSON.stringify(sizes) + "\n")
