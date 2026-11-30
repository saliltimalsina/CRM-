// Safe to import from client components. The English text is the key, so a missing translation falls back to English.
import { NE } from "./i18n-ne";

export type Lang = "en" | "ne";

export type T = (text: string, vars?: Record<string, string | number>) => string;

export function translate(lang: Lang, text: string, vars?: Record<string, string | number>) {
  const template = lang === "ne" ? (NE[text] ?? text) : text;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

export function makeT(lang: Lang): T {
  return (text, vars) => translate(lang, text, vars);
}

export function asLang(value: unknown): Lang {
  return value === "ne" ? "ne" : "en";
}
