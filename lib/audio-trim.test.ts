import assert from "node:assert/strict"
import { test } from "node:test"
import { findVoice } from "./audio-trim"

const RATE = 1000

/** `quiet` seconds of silence, `voice` seconds of a tone, then `after` seconds of silence. */
function clip(quiet: number, voice: number, after: number, noise = 0) {
  const s = new Float32Array(Math.round((quiet + voice + after) * RATE))
  for (let i = 0; i < s.length; i++) {
    const t = i / RATE
    s[i] = t >= quiet && t < quiet + voice ? Math.sin(i) * 0.8 : noise * (i % 2 ? 1 : -1)
  }
  return s
}

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} ≉ ${b}`)

test("cuts the silence on both sides, keeping a small margin", () => {
  const t = findVoice(clip(0.7, 5, 2), RATE)
  near(t.start, 0.66)
  near(t.end, 5.78)
})

test("ignores a faint hiss below the threshold", () => {
  const t = findVoice(clip(0.5, 3, 0.5, 0.01), RATE)
  near(t.start, 0.46)
  near(t.end, 3.58)
})

test("never starts before the file or ends after it", () => {
  const t = findVoice(clip(0, 2, 0), RATE)
  assert.equal(t.start, 0)
  assert.equal(t.end, 2)
})

test("keeps a silent clip whole", () => {
  assert.deepEqual(findVoice(new Float32Array(500), RATE), { start: 0, end: 0.5 })
  assert.deepEqual(findVoice(new Float32Array(0), RATE), { start: 0, end: 0 })
})
