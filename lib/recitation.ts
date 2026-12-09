// Recorded recitations of the Quran.
//
// Most reciters stream ayah by ayah from EveryAyah (everyayah.com): each ayah is its own
// MP3 named SSSAAA.mp3 (surah and ayah, three digits each), so an ayah can be played on
// its own, repeated, or followed by the next to read a whole surah.
//
// Others are recorded one MP3 per surah (mp3quran.net). For those, data/ayah-timings
// holds where each ayah starts in the surah's file (from mp3quran.net's timings), so the
// reader still follows along, repeats an ayah or stops after one.

type BaseReciter = {
  id: string
  /** Name in English and in Arabic. */
  name: string
  nameAr: string
  style: "murattal" | "mujawwad"
}

/** Recorded ayah by ayah. */
export type AyahReciter = BaseReciter & {
  kind: "ayah"
  /** Folder on everyayah.com/data/. */
  folder: string
}

/** Recorded one file per surah, named SSS.mp3. */
export type SurahReciter = BaseReciter & {
  kind: "surah"
  /** The folder the surah files are in; also the key of its sizes in data/recitation-sizes.json. */
  folder: string
  /** Where the recordings come from, credited under the player. */
  source: { name: string; url: string }
  /** The surahs recorded, when not all 114. */
  surahs?: readonly number[]
  /** True when data/ayah-timings/<id>.json says where each ayah starts. */
  timed: boolean
}

export type Reciter = AyahReciter | SurahReciter

const MP3QURAN = { name: "mp3quran.net", url: "https://mp3quran.net/" }

export const RECITERS: readonly Reciter[] = [
  { id: "ghamdi", kind: "ayah", name: "Saad Al-Ghamdi", nameAr: "سعد الغامدي", style: "murattal", folder: "Ghamadi_40kbps" },
  { id: "minshawi", kind: "ayah", name: "Muhammad Siddiq Al-Minshawi", nameAr: "محمد صديق المنشاوي", style: "murattal", folder: "Minshawy_Murattal_128kbps" },
  { id: "minshawi-mujawwad", kind: "ayah", name: "Muhammad Siddiq Al-Minshawi", nameAr: "محمد صديق المنشاوي", style: "mujawwad", folder: "Minshawy_Mujawwad_64kbps" },
  { id: "abdulbasit", kind: "ayah", name: "Abdul Basit Abdul Samad", nameAr: "عبد الباسط عبد الصمد", style: "murattal", folder: "Abdul_Basit_Murattal_64kbps" },
  { id: "abdulbasit-mujawwad", kind: "ayah", name: "Abdul Basit Abdul Samad", nameAr: "عبد الباسط عبد الصمد", style: "mujawwad", folder: "Abdul_Basit_Mujawwad_128kbps" },
  {
    id: "raad-kurdi",
    kind: "surah",
    name: "Raad Al-Kurdi",
    nameAr: "رعد محمد الكردي",
    style: "murattal",
    folder: "https://cdn.mp3quran.net/audio/raad-kurdi/r1/",
    source: MP3QURAN,
    timed: true,
  },
  {
    // Only these surahs of his are published; they come without ayah timings.
    id: "mosad",
    kind: "surah",
    name: "Abdulrahman Mosad",
    nameAr: "عبد الرحمن مسعد",
    style: "murattal",
    folder: "https://archive.org/download/010_20221110/",
    source: { name: "Internet Archive", url: "https://archive.org/details/010_20221110" },
    surahs: [10, 19, 23, 29, 32, 49, 73, 78, 87, 88, 100, 107],
    timed: false,
  },
]

export const DEFAULT_RECITER = RECITERS[0]
export const RECITER_KEY = "mihrab:quran:reciter"
export const AUDIO_SOURCE = { name: "EveryAyah", url: "https://everyayah.com/" }

/** Who to credit for a reciter's recordings. */
export function audioSource(reciter: Reciter) {
  return reciter.kind === "surah" ? reciter.source : AUDIO_SOURCE
}

export function reciterById(id: string | null | undefined): Reciter {
  return RECITERS.find((r) => r.id === id) ?? DEFAULT_RECITER
}

/** Whether a reciter recorded this surah. */
export function recitesSurah(reciter: Reciter, surah: number) {
  return reciter.kind === "ayah" || !reciter.surahs || reciter.surahs.includes(surah)
}

/** The chosen reciter if they recorded this surah, otherwise the default one. */
export function reciterFor(id: string | null | undefined, surah: number): Reciter {
  const r = reciterById(id)
  return recitesSurah(r, surah) ? r : DEFAULT_RECITER
}

/** Whether the player can follow a reciter ayah by ayah (highlight, repeat, stop after one). */
export function followsAyahs(reciter: Reciter) {
  return reciter.kind === "ayah" || reciter.timed
}

/** The reciters who recorded this surah. */
export function recitersFor(surah: number) {
  return RECITERS.filter((r) => recitesSurah(r, surah))
}

const pad = (n: number) => String(n).padStart(3, "0")

/** The MP3 of one ayah. Ayah 0 stands for the basmala, read before a surah's first ayah. */
export function ayahAudioUrl(reciter: Pick<AyahReciter, "folder">, surah: number, ayah: number) {
  const [s, a] = ayah === 0 ? [1, 1] : [surah, ayah]
  return `https://everyayah.com/data/${reciter.folder}/${pad(s)}${pad(a)}.mp3`
}

/** The MP3 of a whole surah, for a reciter recorded surah by surah. */
export function surahAudioUrl(reciter: SurahReciter, surah: number) {
  return `${reciter.folder}${pad(surah)}.mp3`
}

/**
 * Where each ayah starts in a surah's file, in milliseconds, followed by where the last
 * one ends: ayah n runs from [n - 1] to [n]. What comes before the first ayah (the
 * isti‘adha and basmala) stands for ayah 0.
 */
export type SurahTimings = readonly number[]

const timingLoaders: Record<string, () => Promise<{ default: number[][] }>> = {
  "raad-kurdi": () => import("@/data/ayah-timings/raad-kurdi.json"),
}

const timingCache = new Map<string, Promise<number[][] | null>>()

/** A timed reciter's ayah timings for one surah; null if they can't be loaded. */
export function surahTimings(reciter: SurahReciter, surah: number): Promise<SurahTimings | null> {
  const load = timingLoaders[reciter.id]
  if (!reciter.timed || !load) return Promise.resolve(null)
  let all = timingCache.get(reciter.id)
  if (!all) {
    all = load()
      .then((m) => m.default)
      .catch(() => {
        timingCache.delete(reciter.id)
        return null
      })
    timingCache.set(reciter.id, all)
  }
  return all.then((t) => t?.[surah - 1] ?? null)
}

/** The span of ayah n (0 is what comes before ayah 1), in seconds. */
export function ayahSpan(timings: SurahTimings, n: number): { start: number; end: number } {
  const i = Math.min(Math.max(n, 0), timings.length - 1)
  const start = i === 0 ? 0 : timings[i - 1] / 1000
  return { start, end: timings[i] / 1000 }
}

/** The ayah heard at `seconds` into the surah's file: 0 before the first ayah, the last one after the end. */
export function ayahAt(timings: SurahTimings, seconds: number): number {
  const ms = seconds * 1000
  // The first ayah whose end is still ahead.
  let lo = 0
  let hi = timings.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (timings[mid] > ms) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** Al-Fatihah opens with the basmala as its first ayah and At-Tawbah has none. */
export function hasSeparateBasmala(surah: number) {
  return surah !== 1 && surah !== 9
}

/** How the player goes on when an ayah ends. */
export type PlayMode = "surah" | "ayah" | "repeat"
export const PLAY_MODES: readonly PlayMode[] = ["surah", "ayah", "repeat"]

/**
 * The ayah to play after `ayah` ends, or null to stop.
 * Ayah 0 is the basmala, which always leads into ayah 1.
 */
export function nextAyah(ayah: number, total: number, mode: PlayMode): number | null {
  if (ayah === 0) return 1
  if (mode === "repeat") return ayah
  if (mode === "ayah") return null
  return ayah < total ? ayah + 1 : null
}

/** Where to start when someone presses play on an ayah: the basmala first when reading a surah from its start. */
export function startAyah(surah: number, ayah: number, mode: PlayMode) {
  return ayah === 1 && mode === "surah" && hasSeparateBasmala(surah) ? 0 : ayah
}

export type RecitationPrefs = { reciter: string; mode: PlayMode }
export const DEFAULT_RECITATION_PREFS: RecitationPrefs = { reciter: DEFAULT_RECITER.id, mode: "surah" }

export function parseRecitationPrefs(raw: string | null): RecitationPrefs {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<RecitationPrefs>
    return {
      reciter: reciterById(v.reciter).id,
      mode: PLAY_MODES.includes(v.mode as PlayMode) ? (v.mode as PlayMode) : "surah",
    }
  } catch {
    return DEFAULT_RECITATION_PREFS
  }
}

export function loadRecitationPrefs(): RecitationPrefs {
  try {
    return parseRecitationPrefs(window.localStorage.getItem(RECITER_KEY))
  } catch {
    return DEFAULT_RECITATION_PREFS
  }
}

export function saveRecitationPrefs(p: RecitationPrefs) {
  try {
    window.localStorage.setItem(RECITER_KEY, JSON.stringify(p))
  } catch {
    // Not kept in private windows.
  }
}

/** Plays one ayah to its end. Resolves when it finishes or `signal` aborts; rejects if it can't be loaded. */
export function playAyahOnce(audio: HTMLAudioElement, url: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve()
    const done = (fn: () => void) => () => {
      audio.removeEventListener("ended", onEnded)
      audio.removeEventListener("error", onError)
      signal.removeEventListener("abort", onAbort)
      fn()
    }
    const onEnded = done(resolve)
    const onError = done(() => reject(new Error(`Could not play ${url}`)))
    const onAbort = done(() => {
      audio.pause()
      resolve()
    })
    audio.addEventListener("ended", onEnded)
    audio.addEventListener("error", onError)
    signal.addEventListener("abort", onAbort)
    audio.src = url
    audio.play().catch((e: unknown) => {
      if (signal.aborted) return
      onError()
      void e
    })
  })
}

/**
 * Plays the part of a surah's file from `start` to `end` seconds. Resolves when it is
 * done or `signal` aborts; rejects if the file can't be loaded.
 */
export function playSpan(audio: HTMLAudioElement, url: string, start: number, end: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve()
    let timer: ReturnType<typeof setInterval> | null = null
    const finish = (fn: () => void) => {
      if (timer) clearInterval(timer)
      audio.removeEventListener("timeupdate", check)
      audio.removeEventListener("ended", onEnded)
      audio.removeEventListener("error", onError)
      audio.removeEventListener("loadedmetadata", seek)
      signal.removeEventListener("abort", onAbort)
      fn()
    }
    const check = () => {
      if (audio.currentTime >= end) {
        audio.pause()
        finish(resolve)
      }
    }
    const onEnded = () => finish(resolve)
    const onError = () => finish(() => reject(new Error(`Could not play ${url}`)))
    const onAbort = () => {
      audio.pause()
      finish(resolve)
    }
    const seek = () => {
      audio.currentTime = start
    }
    audio.addEventListener("timeupdate", check)
    audio.addEventListener("ended", onEnded)
    audio.addEventListener("error", onError)
    signal.addEventListener("abort", onAbort)
    // timeupdate comes only a few times a second; this stops closer to the end.
    timer = setInterval(check, 50)
    if (audio.src === url && audio.readyState >= 1) seek()
    else {
      audio.addEventListener("loadedmetadata", seek, { once: true })
      audio.src = url
    }
    audio.play().catch(() => {
      if (!signal.aborted) onError()
    })
  })
}
