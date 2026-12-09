"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { findVoice } from "@/lib/audio-trim"
import {
  backgroundPlaybackStarted,
  backgroundPlaybackStopped,
  backgroundPlaybackUpdated,
  onPlaybackAction,
} from "@/lib/background-playback"
import { ayahSources, surahSources } from "@/lib/offline"
import {
  ayahAt,
  ayahSpan,
  DEFAULT_RECITATION_PREFS,
  loadRecitationPrefs,
  nextAyah,
  reciterById,
  reciterFor,
  saveRecitationPrefs,
  startAyah,
  surahTimings,
  type PlayMode,
  type RecitationPrefs,
  type Reciter,
  type SurahTimings,
} from "@/lib/recitation"

export type RecitationStatus = "idle" | "loading" | "playing" | "paused" | "error"

export type Recitation = {
  status: RecitationStatus
  /** The ayah being recited; 0 is the basmala; null when stopped. */
  ayah: number | null
  prefs: RecitationPrefs
  play: (ayah: number) => void
  toggle: () => void
  stop: () => void
  skip: (dir: 1 | -1) => void
  setReciter: (id: string) => void
  setMode: (mode: PlayMode) => void
}

/** One ayah's decoded audio and the part of it where the reciter's voice is. */
type Clip = { buffer: AudioBuffer; start: number; end: number }

/** An ayah lined up on the audio clock. */
type Item = { ayah: number; node: AudioBufferSourceNode; at: number; until: number }

/** Decoded ayahs kept in memory: the one playing, the next, and one spare. Long ayahs are large. */
const CACHE_SIZE = 3
/** A few milliseconds of fade at each join, so a cut never clicks. */
const FADE = 0.006

/** Stops a lined-up ayah and forgets it. */
function silence(item: Item) {
  item.node.onended = null
  try {
    item.node.stop()
  } catch {
    // Never started.
  }
  item.node.disconnect()
}

function newAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null
  const Ctor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  try {
    return Ctor ? new Ctor() : null
  } catch {
    return null
  }
}

/**
 * Plays a surah's recitation ayah by ayah without a pause between them.
 *
 * Each ayah is fetched (from the phone when its surah is downloaded, otherwise from
 * EveryAyah), decoded, trimmed of the silence its file opens and closes with, and
 * scheduled on the Web Audio clock to start the instant the one before it ends. The
 * next ayah is always fetched and lined up while the current one plays, so the joins
 * don't depend on timers, which a phone slows down when the screen is off.
 *
 * If an ayah can't be decoded (say, a server that doesn't allow it), that ayah plays
 * through a plain audio element instead, as before.
 *
 * Reciters recorded one file per surah play that file through the audio element,
 * starting at the chosen ayah; their ayah timings say which ayah is heard, and where to
 * repeat or stop in the "one ayah" and "repeat" modes.
 *
 * Playback goes on with the screen off: see lib/background-playback.ts.
 */
export function useRecitation({ surahId, surahName, total }: { surahId: number; surahName: string; total: number }): Recitation {
  const [prefs, setPrefs] = useState<RecitationPrefs>(DEFAULT_RECITATION_PREFS)
  const [status, setStatus] = useState<RecitationStatus>("idle")
  const [ayah, setAyah] = useState<number | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const cache = useRef(new Map<string, Promise<Clip | null>>())
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // Read inside audio callbacks, which outlive a render.
  const state = useRef({
    ayah: null as number | null,
    prefs: DEFAULT_RECITATION_PREFS,
    /** Bumped whenever playback is stopped or restarted, so stale callbacks do nothing. */
    gen: 0,
    /** Ayahs scheduled on the audio clock, in order; the first is playing or about to. */
    items: [] as Item[],
    /** The last ayah lined up, so a late load for a superseded ayah is dropped. */
    last: null as number | null,
    /** The ayah being fetched to follow the current one. */
    pending: null as number | null,
    /** An ayah that couldn't be decoded, to play through the audio element once the current one ends. */
    deferred: null as number | null,
    /** True while the current ayah plays through the audio element. */
    element: false,
    /** True while a whole surah's file plays through the audio element (a surah-by-surah reciter). */
    span: false,
    /** That surah's ayah timings, or null when it has none. */
    timings: null as SurahTimings | null,
    /** Where to seek once the surah's file is loaded (seconds); null when there. */
    seekTo: null as number | null,
    paused: false,
    fallback: [] as string[],
  })

  useEffect(() => {
    const p = loadRecitationPrefs()
    state.current.prefs = p
    const r = reciterFor(p.reciter, surahId)
    // Have the ayah timings ready before play is pressed.
    if (r.kind === "surah") void surahTimings(r, surahId)
    // The saved reciter lives in localStorage, which only exists after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(p)
  }, [surahId])

  const audio = useCallback(() => {
    if (!audioRef.current) {
      const a = new Audio()
      a.preload = "auto"
      audioRef.current = a
    }
    return audioRef.current
  }, [])

  const context = useCallback(() => {
    ctxRef.current ??= newAudioContext()
    return ctxRef.current
  }, [])

  /** What the lock screen and the Android notification say. */
  const nowPlaying = useCallback(
    (n: number | null, playing: boolean) => ({
      title: n == null || n === 0 ? surahName : `${surahName} · ${surahId}:${n}`,
      text: reciterFor(state.current.prefs.reciter, surahId).name,
      playing,
    }),
    [surahId, surahName],
  )

  const announce = useCallback(
    (n: number) => {
      state.current.ayah = n
      setAyah(n)
      const now = nowPlaying(n, true)
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: now.title, artist: now.text, album: "Mihrab" })
      }
    },
    [nowPlaying],
  )

  /** Fetches, decodes and trims one ayah; null when no source could be decoded. */
  const clip = useCallback(
    (reciter: Reciter, n: number): Promise<Clip | null> => {
      const key = `${reciter.id}/${surahId}/${n}`
      const map = cache.current
      const hit = map.get(key)
      if (hit) {
        // Most recently used goes last.
        map.delete(key)
        map.set(key, hit)
        return hit
      }
      const ctx = context()
      const job = (async () => {
        if (!ctx) return null
        for (const src of ayahSources(reciter, surahId, n)) {
          try {
            const res = await fetch(src)
            if (!res.ok) continue
            const buffer = await ctx.decodeAudioData(await res.arrayBuffer())
            const { start, end } = findVoice(buffer.getChannelData(0), buffer.sampleRate)
            return { buffer, start, end }
          } catch {
            // Try the next source.
          }
        }
        return null
      })()
      map.set(key, job)
      // A failure isn't kept, so pressing play again tries once more.
      void job.then((c) => {
        if (!c && map.get(key) === job) map.delete(key)
      })
      while (map.size > CACHE_SIZE) map.delete(map.keys().next().value as string)
      return job
    },
    [context, surahId],
  )

  /**
   * Silences everything lined up, without changing what the screen shows. With
   * `keepSource`, a surah's file stays loaded, so playing on in it needs no new download.
   */
  const cancel = useCallback((keepSource = false) => {
    const s = state.current
    s.gen++
    s.items.forEach(silence)
    s.items = []
    s.last = null
    s.pending = null
    s.deferred = null
    s.paused = false
    s.seekTo = null
    if (s.element) {
      s.element = false
      const a = audioRef.current
      if (a) {
        a.pause()
        a.muted = false
        if (!(keepSource && s.span)) {
          a.removeAttribute("src")
          a.load()
        }
      }
    }
    s.span = false
  }, [])

  const stop = useCallback(() => {
    cancel()
    if (tickRef.current) clearInterval(tickRef.current)
    tickRef.current = null
    state.current.ayah = null
    setAyah(null)
    setStatus("idle")
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "none"
    backgroundPlaybackStopped()
  }, [cancel])

  /** Follows a surah's file: highlights the ayah heard, and repeats or stops at an ayah's end. */
  const tickSpan = useCallback(() => {
    const s = state.current
    const a = audioRef.current
    if (!a || !s.timings || s.seekTo != null || a.paused) return
    const t = a.currentTime
    const mode = s.prefs.mode
    if (s.ayah != null && s.ayah > 0 && mode !== "surah") {
      const { start, end } = ayahSpan(s.timings, s.ayah)
      if (t >= end) {
        if (mode === "repeat") a.currentTime = start
        else stop()
        return
      }
    }
    const heard = ayahAt(s.timings, t)
    if (heard !== s.ayah) announce(heard)
  }, [announce, stop])

  // Keeps the highlighted ayah in step with what is heard.
  const tick = useCallback(() => {
    const s = state.current
    if (s.span) return tickSpan()
    const ctx = ctxRef.current
    if (s.element || !ctx || s.paused) return
    const now = ctx.currentTime
    const item = s.items.find((i) => now >= i.at && now < i.until)
    if (item) {
      if (s.ayah !== item.ayah) announce(item.ayah)
      setStatus("playing")
    } else if (s.items.length === 0 && s.pending != null) setStatus("loading")
  }, [announce, tickSpan])

  // Declared below; the two call each other.
  const lineUpRef = useRef<(n: number, after: number | null, at: number | null, gen: number) => void>(() => {})

  /** Plays one ayah through the audio element, for when it couldn't be decoded. */
  const playElement = useCallback(
    (n: number) => {
      const s = state.current
      const a = audio()
      const reciter = reciterFor(s.prefs.reciter, surahId)
      s.element = true
      announce(n)
      setStatus("loading")
      const [src, ...fallback] = ayahSources(reciter, surahId, n)
      s.fallback = fallback
      a.src = src
      a.play().catch(() => {
        // A failed load also fires "error", which shows the message.
        if (a.error == null && s.ayah === n) setStatus("paused")
      })
      // Have the next one ready in case it can be decoded.
      const after = nextAyah(n, total, s.prefs.mode)
      if (after != null) void clip(reciter, after)
    },
    [announce, audio, clip, surahId, total],
  )

  /** Seeks a surah's file to where it should start, once it is loaded and the timings are known. */
  const applySeek = useCallback(() => {
    const s = state.current
    const a = audioRef.current
    if (!s.span || s.seekTo == null || !a || a.readyState < 1) return
    a.currentTime = s.seekTo
    s.seekTo = null
    a.muted = false
  }, [])

  /**
   * Plays a surah-by-surah reciter's file from ayah `n`. The file starts at once (still
   * in the tap, so it may make sound), muted until it can seek to the ayah.
   */
  const playSpan = useCallback(
    (n: number) => {
      const s = state.current
      const reciter = reciterFor(s.prefs.reciter, surahId)
      if (reciter.kind !== "surah") return
      // Without timings, the surah plays from its start.
      if (!reciter.timed) n = 0
      const a = audio()
      const gen = s.gen
      s.element = true
      s.span = true
      s.timings = null
      s.seekTo = n === 0 ? 0 : null
      announce(n)
      setStatus("loading")
      const [src, ...fallback] = surahSources(reciter, surahId)
      s.fallback = fallback
      const loaded = a.src === src && a.readyState >= 1
      if (!loaded) a.src = src
      a.muted = n !== 0
      a.play().catch(() => {
        if (a.error == null && s.ayah === n && gen === s.gen) setStatus("paused")
      })
      void surahTimings(reciter, surahId).then((timings) => {
        if (gen !== s.gen) return
        s.timings = timings
        s.seekTo = timings ? ayahSpan(timings, n).start : 0
        applySeek()
      })
      if (loaded) applySeek()
    },
    [announce, applySeek, audio, surahId],
  )

  /** Lines up the ayah after `item`, if there is one. */
  const ahead = useCallback(
    (item: Item, gen: number) => {
      const next = nextAyah(item.ayah, total, state.current.prefs.mode)
      if (next != null) lineUpRef.current(next, item.ayah, item.until, gen)
    },
    [total],
  )

  const onItemEnded = useCallback(
    (item: Item, gen: number) => {
      const s = state.current
      if (gen !== s.gen) return
      s.items = s.items.filter((i) => i !== item)
      item.node.disconnect()
      const following = s.items[0]
      if (following) {
        // The next ayah is already sounding; fetch the one after it.
        ahead(following, gen)
        tick()
      } else if (s.deferred != null) {
        const d = s.deferred
        s.deferred = null
        playElement(d)
      } else if (s.pending != null) setStatus("loading")
      else {
        const next = nextAyah(item.ayah, total, s.prefs.mode)
        if (next == null) stop()
        else lineUpRef.current(next, null, null, gen)
      }
    },
    [ahead, playElement, stop, tick, total],
  )

  /**
   * Fetches ayah `n` and schedules it at `at` on the audio clock (or now, if null),
   * right after ayah `after`.
   */
  const lineUp = useCallback(
    async (n: number, after: number | null, at: number | null, gen: number) => {
      const s = state.current
      const ctx = context()
      if (!ctx) return playElement(n)
      s.pending = n
      const c = await clip(reciterFor(s.prefs.reciter, surahId), n)
      if (gen !== s.gen) return
      if (s.pending === n) s.pending = null
      // The play mode changed while this loaded, or it was already lined up.
      if (after != null && (s.last !== after || nextAyah(after, total, s.prefs.mode) !== n)) return
      const now = ctx.currentTime
      const sounding = s.items.some((i) => i.until > now)
      if (!c) {
        if (sounding) s.deferred = n
        else playElement(n)
        return
      }
      const when = Math.max(at ?? 0, now + 0.03)
      const length = c.end - c.start
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0, when)
      gain.gain.linearRampToValueAtTime(1, when + FADE)
      gain.gain.setValueAtTime(1, Math.max(when + FADE, when + length - FADE))
      gain.gain.linearRampToValueAtTime(0, when + length)
      const node = ctx.createBufferSource()
      node.buffer = c.buffer
      node.connect(gain).connect(ctx.destination)
      const item: Item = { ayah: n, node, at: when, until: when + length }
      node.onended = () => {
        gain.disconnect()
        onItemEnded(item, gen)
      }
      node.start(when, c.start, length)
      s.items.push(item)
      s.last = n
      // The only ayah lined up is the one playing now: fetch the next straight away.
      if (s.items.length === 1) ahead(item, gen)
    },
    [ahead, clip, context, onItemEnded, playElement, surahId, total],
  )
  const tickFn = useRef(tick)
  useEffect(() => {
    lineUpRef.current = (n, after, at, gen) => void lineUp(n, after, at, gen)
    tickFn.current = tick
  }, [lineUp, tick])

  /** Starts reciting from ayah `n`. Called from a tap, so the audio is allowed to start. */
  const load = useCallback(
    (n: number) => {
      const reciter = reciterFor(state.current.prefs.reciter, surahId)
      cancel(reciter.kind === "surah")
      tickRef.current ??= setInterval(() => tickFn.current(), 100)
      backgroundPlaybackStarted(nowPlaying(n, true), reciter.kind === "ayah")
      if (reciter.kind === "surah") return playSpan(n)
      const ctx = context()
      if (ctx && ctx.state !== "running") void ctx.resume()
      announce(n)
      setStatus("loading")
      void lineUp(n, null, null, state.current.gen)
    },
    [announce, cancel, context, lineUp, nowPlaying, playSpan, surahId],
  )

  const play = useCallback((n: number) => load(startAyah(surahId, n, state.current.prefs.mode)), [load, surahId])

  const toggle = useCallback(() => {
    const s = state.current
    if (s.ayah == null) return play(1)
    if (s.element) {
      const a = audioRef.current
      if (!a) return play(1)
      if (a.paused) {
        setStatus("loading")
        void a.play().catch(() => setStatus("paused"))
      } else a.pause()
      return
    }
    const ctx = ctxRef.current
    if (!ctx) return play(1)
    if (s.paused) {
      s.paused = false
      setStatus(s.items.length ? "playing" : "loading")
      void ctx.resume()
    } else {
      s.paused = true
      setStatus("paused")
      void ctx.suspend()
    }
  }, [play])

  const skip = useCallback(
    (dir: 1 | -1) => {
      load(Math.min(Math.max(1, (state.current.ayah ?? 0) + dir), total))
    },
    [load, total],
  )

  // The audio element's events, for an ayah playing through it.
  useEffect(() => {
    const a = audio()
    const s = state.current
    const onPlaying = () => s.element && setStatus("playing")
    const onWaiting = () => s.element && setStatus("loading")
    const onPause = () => {
      if (s.element && s.ayah != null && !a.ended) setStatus("paused")
    }
    const onEnded = () => {
      if (!s.element) return
      // The surah's file reached its end.
      if (s.span) return stop()
      s.element = false
      const now = s.ayah
      const after = now == null ? null : nextAyah(now, total, s.prefs.mode)
      if (after == null) stop()
      else lineUpRef.current(after, null, null, s.gen)
    }
    const onError = () => {
      if (!s.element || s.ayah == null) return
      const next = s.fallback.shift()
      if (next) {
        // A surah's file seeks again once the next source loads.
        if (s.span && s.seekTo == null && s.ayah) s.seekTo = s.timings ? ayahSpan(s.timings, s.ayah).start : 0
        a.src = next
        void a.play().catch(() => {})
      } else setStatus("error")
    }
    const onMeta = () => applySeek()
    const onTime = () => s.span && tickFn.current()
    a.addEventListener("loadedmetadata", onMeta)
    a.addEventListener("timeupdate", onTime)
    a.addEventListener("playing", onPlaying)
    a.addEventListener("waiting", onWaiting)
    a.addEventListener("pause", onPause)
    a.addEventListener("ended", onEnded)
    a.addEventListener("error", onError)
    return () => {
      a.removeEventListener("loadedmetadata", onMeta)
      a.removeEventListener("timeupdate", onTime)
      a.removeEventListener("playing", onPlaying)
      a.removeEventListener("waiting", onWaiting)
      a.removeEventListener("pause", onPause)
      a.removeEventListener("ended", onEnded)
      a.removeEventListener("error", onError)
    }
  }, [applySeek, audio, stop, total])

  // Lock-screen and headset buttons.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return
    const ms = navigator.mediaSession
    const set = (action: MediaSessionAction, fn: (() => void) | null) => {
      try {
        ms.setActionHandler(action, fn)
      } catch {
        // Not every browser knows every action.
      }
    }
    set("play", toggle)
    set("pause", toggle)
    set("stop", stop)
    set("nexttrack", () => skip(1))
    set("previoustrack", () => skip(-1))
    return () => {
      for (const action of ["play", "pause", "stop", "nexttrack", "previoustrack"] as const) set(action, null)
    }
  }, [toggle, stop, skip])

  useEffect(() => {
    if ("mediaSession" in navigator && status !== "idle") {
      navigator.mediaSession.playbackState = status === "paused" || status === "error" ? "paused" : "playing"
    }
  }, [status])

  // The Android notification follows the ayah and pause state.
  useEffect(() => {
    if (status !== "idle") backgroundPlaybackUpdated(nowPlaying(ayah, status !== "paused" && status !== "error"))
  }, [status, ayah, nowPlaying])

  // Its Pause/Play and Stop buttons.
  useEffect(
    () =>
      onPlaybackAction((action) => {
        if (action === "stop") stop()
        else toggle()
      }),
    [toggle, stop],
  )

  // Leaving the surah stops the recitation.
  useEffect(
    () => () => {
      cancel()
      backgroundPlaybackStopped()
      if (tickRef.current) clearInterval(tickRef.current)
      tickRef.current = null
      const a = audioRef.current
      if (a) {
        a.pause()
        a.removeAttribute("src")
      }
      void ctxRef.current?.close().catch(() => {})
      ctxRef.current = null
    },
    [cancel],
  )

  const update = (next: RecitationPrefs) => {
    state.current.prefs = next
    setPrefs(next)
    saveRecitationPrefs(next)
  }

  const setReciter = (id: string) => {
    const s = state.current
    const was = s.ayah
    const playing = was != null && !s.paused && (!s.element || !audioRef.current?.paused)
    const next = reciterById(id)
    if (next.kind === "surah") void surahTimings(next, surahId)
    update({ ...s.prefs, reciter: next.id })
    // Switching voices mid-ayah starts that ayah again in the new voice.
    if (was != null && playing) load(was)
  }

  const setMode = (mode: PlayMode) => {
    update({ ...state.current.prefs, mode })
    // What was lined up to follow the current ayah may no longer be next.
    const s = state.current
    const [current, ...rest] = s.items
    if (!current) return
    rest.forEach(silence)
    s.items = [current]
    s.last = current.ayah
    s.deferred = null
    ahead(current, s.gen)
  }

  return { status, ayah, prefs, play, toggle, stop, skip, setReciter, setMode }
}
