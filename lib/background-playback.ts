"use client"

// Keeps a Quran recitation going when the screen goes off or the app is in the background.
//
// In the Android app, a media playback foreground service (MihrabPlayback,
// android/.../playback/) shows a notification with what is playing and keeps the phone
// awake and online; without it Android lets the app sleep and the recitation stops after
// the ayah that was playing. In a browser, a looping silent <audio> element plays
// alongside, so the browser treats the page as playing media: it keeps it running and
// shows its lock-screen controls (the ayahs themselves play through Web Audio, which
// browsers don't count as media).
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core"

export type NowPlaying = { title: string; text: string; playing: boolean }
export type PlaybackAction = "toggle" | "stop"

type NativePlayback = {
  start(options: NowPlaying): Promise<void>
  update(options: NowPlaying): Promise<void>
  stop(): Promise<void>
  addListener(event: "action", fn: (e: { action: PlaybackAction }) => void): Promise<PluginListenerHandle>
}

const Native = registerPlugin<NativePlayback>("MihrabPlayback")

const native = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"

let active = false
let keepAlive: HTMLAudioElement | null = null
let silenceUrl: string | null = null

/** Ten seconds of silence as an 8 kHz, 8-bit WAV (browsers show media controls only for media a few seconds long). */
function silence(): string {
  if (silenceUrl) return silenceUrl
  const rate = 8000
  const n = rate * 10
  const buf = new ArrayBuffer(44 + n)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, "RIFF")
  v.setUint32(4, 36 + n, true)
  str(8, "WAVE")
  str(12, "fmt ")
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, rate, true)
  v.setUint32(28, rate, true)
  v.setUint16(32, 1, true)
  v.setUint16(34, 8, true)
  str(36, "data")
  v.setUint32(40, n, true)
  new Uint8Array(buf, 44).fill(128)
  silenceUrl = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }))
  return silenceUrl
}

/**
 * Call when a recitation starts, from the tap that started it. `webAudio` says the
 * ayahs play through Web Audio, which needs the silent element in a browser; an
 * <audio> element playing the recitation already counts as media.
 */
export function backgroundPlaybackStarted(now: NowPlaying, webAudio: boolean) {
  active = true
  if (native()) {
    void Native.start(now).catch(() => {})
    return
  }
  if (!webAudio) {
    stopKeepAlive()
    return
  }
  try {
    keepAlive ??= Object.assign(new Audio(), { loop: true })
    if (keepAlive.src !== silence()) keepAlive.src = silence()
    void keepAlive.play().catch(() => {})
  } catch {
    // No audio element (an old browser): plays as before.
  }
}

/** What is playing changed: the ayah, or paused and playing again. */
export function backgroundPlaybackUpdated(now: NowPlaying) {
  if (!active) return
  if (native()) {
    void Native.update(now).catch(() => {})
    return
  }
  if (!keepAlive) return
  if (now.playing) void keepAlive.play().catch(() => {})
  else keepAlive.pause()
}

function stopKeepAlive() {
  if (!keepAlive) return
  keepAlive.pause()
}

export function backgroundPlaybackStopped() {
  if (!active) return
  active = false
  if (native()) void Native.stop().catch(() => {})
  stopKeepAlive()
}

/** The notification's Pause/Play and Stop buttons, in the Android app. Returns a function that stops listening. */
export function onPlaybackAction(fn: (action: PlaybackAction) => void): () => void {
  if (!native()) return () => {}
  let handle: PluginListenerHandle | null = null
  let gone = false
  void Native.addListener("action", (e) => fn(e.action))
    .then((h) => {
      if (gone) void h.remove()
      else handle = h
    })
    .catch(() => {})
  return () => {
    gone = true
    void handle?.remove()
  }
}
