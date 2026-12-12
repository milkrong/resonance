import locales from "locale-codes";

/**
 * Country / region options for voice creation, derived from `locale-codes`.
 *
 * Country names are localized to Simplified Chinese via `Intl.DisplayNames`,
 * and each country maps to the BCP-47 locale tags available for it so the
 * language picker can be scoped by the selected country.
 */

export type CountryOption = {
  code: string; // ISO 3166-1 alpha-2, e.g. "CN"
  name: string; // localized name, e.g. "中国"
  flag: string; // flag emoji
};

export type LanguageOption = {
  value: string; // BCP-47 tag, e.g. "zh-CN"
  label: string; // localized language label
};

const regionNames = new Intl.DisplayNames(["zh-CN"], { type: "region" });
const languageNames = new Intl.DisplayNames(["zh-CN"], { type: "language" });

export const DEFAULT_COUNTRY = "CN";
export const DEFAULT_LANGUAGE = "zh-CN";

function flagEmoji(code: string): string {
  return code
    .toUpperCase()
    .replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
}

/** Extract the region (country) subtag from a BCP-47 tag, if any. */
export function regionOf(tag: string): string | null {
  try {
    return new Intl.Locale(tag).region ?? null;
  } catch {
    return null;
  }
}

export function parseLanguage(tag: string) {
  const code = regionOf(tag);
  if (!code) return { flag: "", region: languageLabel(tag) };
  return { flag: /^[A-Z]{2}$/.test(code) ? flagEmoji(code) : "", region: regionNames.of(code) ?? code };
}

function languageLabel(tag: string): string {
  try {
    return languageNames.of(tag) ?? tag;
  } catch {
    return tag;
  }
}

// Group every locale tag by its country.
const localesByCountry = new Map<string, LanguageOption[]>();
for (const locale of locales.all) {
  if (!locale.tag) continue;
  const region = regionOf(locale.tag);
  if (!region || !/^[A-Z]{2}$/.test(region)) continue;
  const list = localesByCountry.get(region) ?? [];
  if (!list.some((l) => l.value === locale.tag)) {
    list.push({ value: locale.tag, label: languageLabel(locale.tag) });
  }
  localesByCountry.set(region, list);
}

export const COUNTRY_OPTIONS: CountryOption[] = [...localesByCountry.keys()]
  .map((code) => {
    let name = code;
    try {
      name = regionNames.of(code) ?? code;
    } catch {
      /* keep code as fallback */
    }
    return { code, name, flag: flagEmoji(code) };
  })
  .sort((a, b) => {
    // Surface China first, then sort the rest by localized name.
    if (a.code === DEFAULT_COUNTRY) return -1;
    if (b.code === DEFAULT_COUNTRY) return 1;
    return a.name.localeCompare(b.name, "zh-CN");
  });

/** Locale options available for a country, sorted by label. */
export function languagesForCountry(code: string): LanguageOption[] {
  return (localesByCountry.get(code) ?? [])
    .slice()
    .sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
}

/** The default (or first) locale for a country. */
export function defaultLanguageForCountry(code: string): string {
  const options = languagesForCountry(code);
  const preferred = options.find((o) => o.value === DEFAULT_LANGUAGE);
  return preferred?.value ?? options[0]?.value ?? DEFAULT_LANGUAGE;
}
