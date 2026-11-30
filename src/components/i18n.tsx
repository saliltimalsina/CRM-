"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeT, type Lang, type T } from "@/lib/i18n";

const Context = createContext<{ lang: Lang; t: T }>({ lang: "en", t: makeT("en") });

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(() => ({ lang, t: makeT(lang) }), [lang]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useT() {
  return useContext(Context).t;
}

export function useLang() {
  return useContext(Context).lang;
}
