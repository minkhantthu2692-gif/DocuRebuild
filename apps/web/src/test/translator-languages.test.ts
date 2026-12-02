import { describe, expect, it } from "vitest";

import {
  TRANSLATION_LANGUAGE_CODES,
} from "@docurebuild/shared-types";

import {
  filterTranslationLanguages,
  rememberTranslationLanguage,
  sortedTranslationLanguages,
  translationLanguageLabel,
} from "@/lib/translator-languages";

describe("translator language catalog", () => {
  it("contains every ISO 639-1 language", () => {
    expect(TRANSLATION_LANGUAGE_CODES).toHaveLength(183);
    expect(TRANSLATION_LANGUAGE_CODES).toContain("en");
    expect(TRANSLATION_LANGUAGE_CODES).toContain("my");
    expect(TRANSLATION_LANGUAGE_CODES).toContain("fr");
  });

  it("localizes names and searches by name or code", () => {
    expect(translationLanguageLabel("fr", "en-US")).toBe("French");
    expect(translationLanguageLabel("my", "en-US")).toBe("Burmese");
    expect(translationLanguageLabel("fr", "my-MM")).not.toBe("French");

    expect(filterTranslationLanguages(["fr", "de"], "french", "en-US")).toEqual([
      "fr",
    ]);
    expect(filterTranslationLanguages(["fr", "de"], "DE", "en-US")).toEqual([
      "de",
    ]);
  });

  it("sorts English names A-Z and Burmese names with Myanmar collation", () => {
    const english = sortedTranslationLanguages("en-US");
    expect(english[0]).toBe("ab");
    expect(english.at(-1)).toBe("zu");

    const burmese = sortedTranslationLanguages("my-MM");
    const labels = burmese.map((code) =>
      translationLanguageLabel(code, "my-MM"),
    );
    expect(labels.indexOf("ဂျပန်")).toBeLessThan(labels.indexOf("ပြင်သစ်"));
    expect(labels.indexOf("ပြင်သစ်")).toBeLessThan(labels.indexOf("မြန်မာ"));
    expect(labels.indexOf("မြန်မာ")).toBeLessThan(labels.indexOf("အင်္ဂလိပ်"));
  });

  it("keeps recent languages unique and newest first", () => {
    expect(rememberTranslationLanguage(["fr", "ja"], "de")).toEqual([
      "de",
      "fr",
      "ja",
    ]);
    expect(rememberTranslationLanguage(["de", "fr", "ja"], "fr")).toEqual([
      "fr",
      "de",
      "ja",
    ]);
    expect(rememberTranslationLanguage(["aa", "ab", "ae", "af", "ak", "am"], "fr")).toHaveLength(6);
  });
});
