import type { Locale } from "@/lib/i18n/locales"
import { MESSAGES } from "@/lib/i18n/messages"
import { getLocale } from "@/lib/i18n/store"

export type Vars = Record<string, string | number>

const PLURAL_ORDER = ["one", "few", "many", "other"] as const
const pluralRules = new Map<Locale, Intl.PluralRules>()

/**
 * Picks a plural form for "{n|form1|form2|...}" in a translation. The forms follow the
 * language's plural categories in the order one, few, many, other (Russian: аят|аята|аятов),
 * and the last form given stands in for any category left out.
 */
function plural(locale: Locale, value: string | number, forms: string[]) {
  let rules = pluralRules.get(locale)
  if (!rules) {
    rules = new Intl.PluralRules(locale)
    pluralRules.set(locale, rules)
  }
  const at = PLURAL_ORDER.indexOf(rules.select(Number(value)) as (typeof PLURAL_ORDER)[number])
  return forms[Math.min(at, forms.length - 1)] ?? forms[forms.length - 1]
}

export function translate(locale: Locale, key: string, vars?: Vars) {
  const template = (locale !== "en" && MESSAGES[locale]?.[key]) || key
  if (!vars) return template
  return template.replace(/\{(\w+)((?:\|[^|}]*)+)?\}/g, (whole: string, name: string, forms?: string) => {
    if (!(name in vars)) return whole
    return forms ? plural(locale, vars[name], forms.slice(1).split("|")) : String(vars[name])
  })
}

/** Translate outside React (formatting helpers, notification text) with the current language. */
export function tNow(key: string, vars?: Vars) {
  return translate(typeof window === "undefined" ? "en" : getLocale(), key, vars)
}
