import assert from "node:assert/strict"
import { test } from "node:test"
import { translate } from "./i18n/translate"
import { LOCALES } from "./i18n/locales"
import { MESSAGES } from "./i18n/messages"

test("Russian is an interface language", () => {
  assert.ok(LOCALES.some((l) => l.code === "ru"))
  assert.equal(translate("ru", "Qibla"), "Кибла")
})

test("Russian plurals follow the number", () => {
  assert.equal(translate("ru", "{n} ayahs", { n: 1 }), "1 аят")
  assert.equal(translate("ru", "{n} ayahs", { n: 3 }), "3 аята")
  assert.equal(translate("ru", "{n} ayahs", { n: 7 }), "7 аятов")
  assert.equal(translate("ru", "{n} ayahs", { n: 11 }), "11 аятов")
  assert.equal(translate("ru", "{n} ayahs", { n: 21 }), "21 аят")
  assert.equal(translate("ru", "{n} hadiths in {books} books", { n: 7563, books: 97 }), "7563 хадиса в 97 книгах")
})

test("plain placeholders still work and unknown ones stay", () => {
  assert.equal(translate("en", "Ayah {n} of {total}", { n: 2 }), "Ayah 2 of {total}")
  assert.equal(translate("de", "{n} ayahs", { n: 3 }), MESSAGES.de!["{n} ayahs"].replace("{n}", "3"))
})

test("every translation keeps the English placeholders", () => {
  for (const [locale, dict] of Object.entries(MESSAGES)) {
    for (const [key, value] of Object.entries(dict!)) {
      const want = [...key.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
      const have = [...new Set([...value.matchAll(/\{(\w+)[}|]/g)].map((m) => m[1]))].sort()
      assert.deepEqual(have, [...new Set(want)].sort(), `${locale}: ${key}`)
    }
  }
})

test("the dedication names Jamil and Halima in every language", () => {
  const names = {
    en: ["Jamil", "Halima"], ar: ["جميل", "حليمة"], de: ["Jamil", "Halima"], it: ["Jamil", "Halima"], zh: ["贾米勒", "哈丽玛"],
    ja: ["ジャミール", "ハリーマ"], tr: ["Cemil", "Halime"], pt: ["Jamil", "Halima"], es: ["Jamil", "Halima"], ru: ["Джамил", "Халим"],
  }
  const lines = ["Jamil and Halima", "I dedicate Mihrab to my father, Jamil, and my mother, Halima.", "Dedicated to my parents, Jamil and Halima"]
  for (const { code } of LOCALES) {
    for (const line of lines) for (const name of names[code]) assert.ok(translate(code, line).includes(name), `${code}: ${line}`)
  }
})
