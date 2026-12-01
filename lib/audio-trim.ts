// Finds where the voice starts and ends in a recorded ayah, so ayahs can be joined
// without the silence each file carries at its edges. EveryAyah's files open and close
// with anywhere from a few hundredths of a second to two seconds of quiet (plus the
// MP3 encoder's own padding), which is what made a pause between ayahs.

export type Trim = {
  /** Seconds into the file where playback should start. */
  start: number
  /** Seconds into the file where playback should stop. */
  end: number
}

export type TrimOptions = {
  /** Loudness, relative to the file's peak, below which a stretch counts as silence. */
  threshold?: number
  /** Length of each measured stretch, in seconds. */
  window?: number
  /** Quiet kept before the voice starts, in seconds, so the first breath isn't clipped. */
  lead?: number
  /** Quiet kept after the voice ends, in seconds, so the last letter fades out naturally. */
  tail?: number
}

/**
 * The part of `samples` (one channel at `rate` Hz) between its first and last stretch
 * that is louder than `threshold` of its peak, with a little margin kept on each side.
 * A silent or empty clip keeps its full length.
 */
export function findVoice(samples: Float32Array, rate: number, opts: TrimOptions = {}): Trim {
  const { threshold = 0.04, window = 0.01, lead = 0.04, tail = 0.08 } = opts
  const length = samples.length / rate
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i])
    if (v > peak) peak = v
  }
  if (peak === 0 || samples.length === 0) return { start: 0, end: length }

  const size = Math.max(1, Math.round(window * rate))
  const level = peak * threshold
  const loud = (from: number) => {
    const to = Math.min(samples.length, from + size)
    for (let i = from; i < to; i++) if (Math.abs(samples[i]) >= level) return true
    return false
  }

  let first = 0
  while (first < samples.length && !loud(first)) first += size
  let last = Math.floor((samples.length - 1) / size) * size
  while (last > first && !loud(last)) last -= size
  const voiceEnd = Math.min(samples.length, last + size)

  const start = Math.max(0, first / rate - lead)
  const end = Math.min(length, voiceEnd / rate + tail)
  return end > start ? { start, end } : { start: 0, end: length }
}
