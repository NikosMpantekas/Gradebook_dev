import i18n from "../i18n/i18n";
import { el, enUS } from "date-fns/locale";

// ponytail: prefix check handles browser-detected tags like 'en-US'/'en-GB' that miss exact map lookup
const isEnglish = (lang = i18n.resolvedLanguage || i18n.language) =>
  String(lang || "").toLowerCase().startsWith("en");

/** BCP 47 locale string for toLocaleDateString/toLocaleString */
export const getDateLocale = (lang) => (isEnglish(lang) ? "en-US" : "el-GR");

/** date-fns locale object for format() */
export const getDateFnsLocale = (lang) => (isEnglish(lang) ? enUS : el);
