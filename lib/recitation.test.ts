import assert from "node:assert/strict"
import { test } from "node:test"
import { ayahAt, ayahAudioUrl, ayahSpan, followsAyahs, nextAyah, parseRecitationPrefs, RECITERS, recitersFor, reciterById, reciterFor, startAyah, surahAudioUrl } from "./recitation"

test("ayah files are named by three-digit surah and ayah", () => {
  const ghamdi = reciterById("ghamdi")
  assert.equal(ayahAudioUrl(ghamdi, 2, 255), "https://everyayah.com/data/Ghamadi_40kbps/002255.mp3")
  assert.equal(ayahAudioUrl(reciterById("abdulbasit-mujawwad"), 114, 6), "https://everyayah.com/data/Abdul_Basit_Mujawwad_128kbps/114006.mp3")
})

test("the basmala (ayah 0) plays Al-Fatihah's first ayah", () => {
  assert.equal(ayahAudioUrl(reciterById("minshawi"), 36, 0), "https://everyayah.com/data/Minshawy_Murattal_128kbps/001001.mp3")
})

test("reading a surah from the start begins with the basmala, except Al-Fatihah and At-Tawbah", () => {
  assert.equal(startAyah(2, 1, "surah"), 0)
  assert.equal(startAyah(1, 1, "surah"), 1)
  assert.equal(startAyah(9, 1, "surah"), 1)
  assert.equal(startAyah(2, 5, "surah"), 5)
  assert.equal(startAyah(2, 1, "ayah"), 1)
})

test("what plays next depends on the mode", () => {
  assert.equal(nextAyah(0, 7, "ayah"), 1)
  assert.equal(nextAyah(3, 7, "surah"), 4)
  assert.equal(nextAyah(7, 7, "surah"), null)
  assert.equal(nextAyah(3, 7, "ayah"), null)
  assert.equal(nextAyah(3, 7, "repeat"), 3)
})

test("saved choices fall back to defaults", () => {
  assert.deepEqual(parseRecitationPrefs(null), { reciter: "ghamdi", mode: "surah" })
  assert.deepEqual(parseRecitationPrefs("not json"), { reciter: "ghamdi", mode: "surah" })
  assert.deepEqual(parseRecitationPrefs('{"reciter":"nobody","mode":"loop"}'), { reciter: "ghamdi", mode: "surah" })
  assert.deepEqual(parseRecitationPrefs('{"reciter":"minshawi-mujawwad","mode":"repeat"}'), { reciter: "minshawi-mujawwad", mode: "repeat" })
})

test("reciter ids are unique", () => {
  assert.equal(new Set(RECITERS.map((r) => r.id)).size, RECITERS.length)
})

test("surah-by-surah reciters play one file per surah", () => {
  const raad = reciterById("raad-kurdi")
  assert.equal(raad.kind, "surah")
  if (raad.kind !== "surah") return
  assert.equal(surahAudioUrl(raad, 2), "https://cdn.mp3quran.net/audio/raad-kurdi/r1/002.mp3")
})

test("ayah timings say which ayah is heard and where each one runs", () => {
  // Al-Fatihah: ayah 1 from 4.3 s to 7.3 s, ayah 7 ends at 41.68 s.
  const t = [4300, 7300, 12560, 14840, 17020, 22600, 26060, 41680]
  assert.equal(ayahAt(t, 0), 0)
  assert.equal(ayahAt(t, 4.3), 1)
  assert.equal(ayahAt(t, 7.29), 1)
  assert.equal(ayahAt(t, 7.3), 2)
  assert.equal(ayahAt(t, 30), 7)
  assert.equal(ayahAt(t, 99), 7)
  assert.deepEqual(ayahSpan(t, 0), { start: 0, end: 4.3 })
  assert.deepEqual(ayahSpan(t, 2), { start: 7.3, end: 12.56 })
  assert.deepEqual(ayahSpan(t, 7), { start: 26.06, end: 41.68 })
})

test("a surah the chosen reciter didn't record falls back to the default reciter", () => {
  assert.equal(reciterFor("mosad", 87).id, "mosad")
  assert.equal(reciterFor("mosad", 2).id, "ghamdi")
  assert.equal(followsAyahs(reciterById("mosad")), false)
  assert.equal(followsAyahs(reciterById("raad-kurdi")), true)
  assert.ok(recitersFor(2).every((r) => r.id !== "mosad"))
})
