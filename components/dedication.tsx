"use client"

import Link from "next/link"
import { StarMark } from "@/components/ornament"
import { DUAS } from "@/lib/duas"
import { LOCALES } from "@/lib/i18n/locales"
import { translate, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/** Al-Isra’ 17:24, the Quran's prayer for parents, as it appears in the duas. */
const VERSE = DUAS.find((d) => d.id === "parents")!

function Verse({ className }: { className?: string }) {
  return (
    <p lang="ar" dir="rtl" className={cn("font-arabic", className)}>
      {VERSE.arabic}
    </p>
  )
}

/** The names as each interface language writes them, without repeats (several use "Jamil"). */
function namesInEveryLanguage() {
  const seen = new Set<string>()
  return LOCALES.flatMap(({ code, dir }) => {
    const names = translate(code, "Jamil and Halima")
    if (seen.has(names)) return []
    seen.add(names)
    return [{ code, dir, names }]
  })
}

/** The full dedication, on the About page. */
export function Dedication({ className }: { className?: string }) {
  const { t, locale } = useT()
  return (
    <section
      id="dedication"
      aria-labelledby="dedication-title"
      className={cn("alfiz scroll-mt-20 px-6 py-8 text-center sm:px-10", className)}
    >
      <StarMark className="size-6 text-brass-bright" />
      <p className="mt-3 text-sm text-brass-bright">{t("A dedication")}</p>
      <h2 id="dedication-title" className="font-display mt-1 text-3xl leading-snug text-[#fbf1de] sm:text-4xl">
        {t("Jamil and Halima")}
      </h2>
      <p className="mx-auto mt-3 max-w-xl text-base leading-7 text-[#fbf1de]">
        {t("I dedicate Mihrab to my father, Jamil, and my mother, Halima.")}
      </p>
      <Verse className="mt-5 text-2xl leading-loose text-brass-bright sm:text-3xl sm:leading-loose" />
      {locale !== "ar" && (
        <p className="mx-auto mt-1 max-w-xl text-sm leading-6 text-[#fbf1de]/85">
          {t("My Lord, have mercy on them both, as they raised me when I was small.")}
        </p>
      )}
      <p className="mt-1 text-xs text-[#fbf1de]/70">{VERSE.reference}</p>
      <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-[#fbf1de]">
        {t("O Allah, bless them, forgive them and have mercy on them, in their life and after it. Give them health and a long life in obedience to You, make this app an ongoing charity for them, and gather us together in Paradise.")}
      </p>
      <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-[#fbf1de]/85">
        {t("If Mihrab helps you, please say a prayer for them, and for your own parents.")}
      </p>
      <p className="mt-4 text-sm text-brass-bright">{t("Mohammed Hamada")}</p>
      <ul
        aria-label={t("Their names in every language of the app")}
        className="mx-auto mt-6 flex max-w-xl flex-wrap justify-center gap-x-5 gap-y-1 border-t border-brass-bright/30 pt-4 text-sm text-[#fbf1de]/85"
      >
        {namesInEveryLanguage().map(({ code, dir, names }) => (
          <li key={code} lang={code} dir={dir}>
            {names}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The short dedication at the end of the home page. */
export function DedicationCard({ className }: { className?: string }) {
  const { t } = useT()
  return (
    <section aria-labelledby="dedication-card-title" className={cn("andalus-card px-5 py-5 text-center", className)}>
      <h2 id="dedication-card-title" className="font-display text-2xl leading-snug text-grove">
        {t("Dedicated to my parents, Jamil and Halima")}
      </h2>
      <Verse className="mt-2 text-2xl leading-loose text-brass" />
      <p className="mx-auto mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
        {t("May Allah bless them and have mercy on them, in their life and after it. Please say a prayer for them.")}
      </p>
      <Link
        href="/about/#dedication"
        className="mt-2 inline-flex min-h-11 items-center text-sm text-grove underline underline-offset-4"
      >
        {t("Read the dedication")}
      </Link>
    </section>
  )
}
