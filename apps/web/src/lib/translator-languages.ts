import {
  TRANSLATION_LANGUAGE_CODES,
  TRANSLATION_LANGUAGE_LABELS,
  type TranslationLanguage,
} from "@docurebuild/shared-types";

const displayNamesCache = new Map<string, Intl.DisplayNames | null>();
const sortedCache = new Map<string, TranslationLanguage[]>();

function displayNames(locale: string): Intl.DisplayNames | null {
  if (displayNamesCache.has(locale)) {
    return displayNamesCache.get(locale) ?? null;
  }
  if (typeof Intl.DisplayNames !== "function") {
    displayNamesCache.set(locale, null);
    return null;
  }
  try {
    const names = new Intl.DisplayNames([locale], {
      type: "language",
      fallback: "none",
    });
    displayNamesCache.set(locale, names);
    return names;
  } catch {
    displayNamesCache.set(locale, null);
    return null;
  }
}

/** Localized name for an ISO 639-1 code, with the English catalog as fallback. */
export function translationLanguageLabel(
  code: TranslationLanguage,
  locale: string,
): string {
  try {
    const label = displayNames(locale)?.of(code);
    if (label) return label;
  } catch {
    /* Fall back to the shared English label. */
  }
  return TRANSLATION_LANGUAGE_LABELS[code] ?? code;
}

/** All supported languages sorted with the active locale's collation rules. */
export function sortedTranslationLanguages(
  locale: string,
): readonly TranslationLanguage[] {
  const cached = sortedCache.get(locale);
  if (cached) return cached;
  const collator = new Intl.Collator(locale, {
    sensitivity: "base",
    numeric: true,
  });
  const sorted = [...TRANSLATION_LANGUAGE_CODES].sort(
    (left, right) =>
      collator.compare(
        translationLanguageLabel(left, locale),
        translationLanguageLabel(right, locale),
      ) || left.localeCompare(right),
  );
  sortedCache.set(locale, sorted);
  return sorted;
}

/** Keep recently chosen languages first, without duplicates. */
export function rememberTranslationLanguage(
  recent: readonly TranslationLanguage[],
  code: TranslationLanguage,
  limit = 6,
): TranslationLanguage[] {
  return [code, ...recent.filter((language) => language !== code)].slice(
    0,
    limit,
  );
}

/** Case-insensitive search over the localized name and the raw code. */
export function filterTranslationLanguages(
  codes: readonly TranslationLanguage[],
  query: string,
  locale: string,
): TranslationLanguage[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [...codes];
  return codes.filter((code) =>
    `${translationLanguageLabel(code, locale)} ${code}`
      .toLocaleLowerCase()
      .includes(needle),
  );
}
