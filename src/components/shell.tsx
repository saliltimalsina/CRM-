"use client";

import {
  IconBox,
  IconChartBar,
  IconFileDescription,
  IconLanguage,
  IconLayoutDashboard,
  IconLogout,
  IconMenu2,
  IconMoon,
  IconReceipt,
  IconSearch,
  IconSettings,
  IconSparkles,
  IconSun,
  IconUsers,
  IconWallet,
  IconWifiOff,
  IconX,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { logoutAction, setLanguageAction } from "@/app/actions";
import type { Lang } from "@/lib/i18n";
import { LangProvider, useLang, useT } from "./i18n";
import { AiPanel } from "./ai/ai-panel";
import { CommandPalette } from "./command-palette";
import { ToastProvider } from "./toast";
import { Avatar, cx, Kbd } from "./ui";

export const NAV = [
  { href: "/", label: "Dashboard", icon: IconLayoutDashboard },
  { href: "/customers", label: "Customers", icon: IconUsers },
  { href: "/sales", label: "Sales", icon: IconReceipt },
  { href: "/products", label: "Products", icon: IconBox },
  { href: "/quotations", label: "Quotations", icon: IconFileDescription },
  { href: "/expenses", label: "Expenses", icon: IconWallet },
] as const;

type AiState = { open: boolean; prompt: string | null; nonce: number; files: File[] };
type ShellContext = {
  openAi: (prompt?: string, files?: File[]) => void;
  closeAi: () => void;
  ai: AiState;
  openSearch: () => void;
};
const Context = createContext<ShellContext | null>(null);

export function useShell() {
  const value = useContext(Context);
  if (!value) throw new Error("useShell must be used inside AppShell");
  return value;
}

function ThemeToggle() {
  const t = useT();
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  useEffect(() => {
    // Read the theme the inline script already applied before paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);
  return (
    <button
      type="button"
      className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-fg-2 hover:bg-hover"
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem("khata-theme", next);
        } catch {}
        setTheme(next);
      }}
    >
      {theme === "dark" ? <IconSun size={16} stroke={1.6} /> : <IconMoon size={16} stroke={1.6} />}
      {theme === "dark" ? t("Light mode") : t("Dark mode")}
    </button>
  );
}

function LanguageToggle() {
  const lang = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-fg-2 hover:bg-hover disabled:opacity-60"
      onClick={() =>
        start(async () => {
          await setLanguageAction(lang === "ne" ? "en" : "ne");
          router.refresh();
        })
      }
    >
      <IconLanguage size={16} stroke={1.6} />
      {lang === "ne" ? "English" : "नेपाली"}
    </button>
  );
}

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

// Phones on 3G drop out often. Say so plainly instead of letting a Save fail with a vague error.
function OfflineBanner() {
  const t = useT();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="flex shrink-0 items-center gap-2 bg-warning-soft px-3 py-1.5 text-[12px] text-warning">
      <IconWifiOff size={14} />
      {t("No internet. Your unfinished bill is kept on this phone; save it when you are back online.")}
    </div>
  );
}

function Sidebar({ shopName, userName, role, onNavigate }: { shopName: string; userName: string; role: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { openAi, openSearch } = useShell();
  const t = useT();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));
  return (
    <div className="flex h-full flex-col gap-1 px-2 py-2">
      <div className="flex h-10 items-center gap-2 px-1">
        <span className="flex size-6 shrink-0 items-center justify-center rounded bg-accent text-[12px] font-bold text-white">{shopName.charAt(0).toUpperCase()}</span>
        <span className="truncate font-semibold">{shopName}</span>
      </div>
      <button type="button" onClick={openSearch} className="flex h-7 items-center gap-2 rounded-md px-2 text-fg-2 hover:bg-hover">
        <IconSearch size={16} stroke={1.6} />
        <span className="flex-1 text-left">{t("Search")}</span>
        <Kbd>⌘K</Kbd>
      </button>
      <button
        type="button"
        onClick={() => {
          openAi();
          onNavigate?.();
        }}
        className="flex h-7 items-center gap-2 rounded-md px-2 text-fg-2 hover:bg-hover"
      >
        <IconSparkles size={16} stroke={1.6} className="text-accent" />
        <span className="flex-1 text-left">{t("Ask AI")}</span>
        <Kbd>⌘J</Kbd>
      </button>
      <div className="mt-3 mb-1 px-2 text-[11px] font-semibold text-fg-3">{t("Workspace")}</div>
      <nav className="flex flex-col gap-px">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cx(
              "flex h-7 items-center gap-2 rounded-md px-2 transition-colors",
              isActive(item.href) ? "bg-active font-medium text-fg" : "text-fg-2 hover:bg-hover",
            )}
          >
            <item.icon size={16} stroke={1.6} />
            {t(item.label)}
          </Link>
        ))}
      </nav>
      <div className="mt-3 mb-1 px-2 text-[11px] font-semibold text-fg-3">{t("More")}</div>
      <Link href="/reports" onClick={onNavigate} className={cx("flex h-7 items-center gap-2 rounded-md px-2", isActive("/reports") ? "bg-active font-medium text-fg" : "text-fg-2 hover:bg-hover")}>
        <IconChartBar size={16} stroke={1.6} />
        {t("Reports")}
      </Link>
      <Link href="/settings" onClick={onNavigate} className={cx("flex h-7 items-center gap-2 rounded-md px-2", isActive("/settings") ? "bg-active font-medium text-fg" : "text-fg-2 hover:bg-hover")}>
        <IconSettings size={16} stroke={1.6} />
        {t("Settings")}
      </Link>
      <div className="mt-auto flex flex-col gap-px border-t border-line-2 pt-2">
        <LanguageToggle />
        <ThemeToggle />
        <div className="flex h-9 items-center gap-2 px-2">
          <Avatar name={userName} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium">{userName}</div>
            <div className="text-[11px] text-fg-3 capitalize">{t(role === "owner" ? "Owner" : "Staff")}</div>
          </div>
          <form action={logoutAction}>
            <button type="submit" aria-label={t("Log out")} title={t("Log out")} className="flex size-7 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg-2">
              <IconLogout size={16} stroke={1.6} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppShell(props: { children: ReactNode; shopName: string; userName: string; role: "owner" | "staff"; aiReady: boolean; lang: Lang }) {
  useEffect(() => {
    document.documentElement.lang = props.lang === "ne" ? "ne" : "en";
  }, [props.lang]);
  return (
    <LangProvider lang={props.lang}>
      <Shell {...props} />
    </LangProvider>
  );
}

function Shell({ children, shopName, userName, role, aiReady }: { children: ReactNode; shopName: string; userName: string; role: "owner" | "staff"; aiReady: boolean }) {
  const t = useT();
  const [ai, setAi] = useState<AiState>({ open: false, prompt: null, nonce: 0, files: [] });
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const pathname = usePathname();

  const openAi = useCallback((prompt?: string, files?: File[]) => setAi((s) => ({ open: true, prompt: prompt ?? null, files: files ?? [], nonce: s.nonce + 1 })), []);
  const closeAi = useCallback(() => setAi((s) => ({ ...s, open: false })), []);
  const openSearch = useCallback(() => setSearchOpen(true), []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((v) => !v);
      } else if (mod && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setAi((s) => ({ ...s, open: !s.open, prompt: null, files: [], nonce: s.nonce + 1 }));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const current = NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)));

  return (
    <ToastProvider>
      <Context.Provider value={{ openAi, closeAi, ai, openSearch }}>
        <div className="flex h-dvh overflow-hidden">
          <aside className="hidden w-[220px] shrink-0 md:block">
            <Sidebar shopName={shopName} userName={userName} role={role} />
          </aside>
          {mobileNav ? (
            <div className="fixed inset-0 z-50 md:hidden">
              <div className="absolute inset-0 bg-black/30" onClick={() => setMobileNav(false)} />
              <aside className="animate-fade-in absolute inset-y-0 left-0 w-[260px] bg-frame shadow-float">
                <Sidebar shopName={shopName} userName={userName} role={role} onNavigate={() => setMobileNav(false)} />
              </aside>
            </div>
          ) : null}
          <div className="flex min-w-0 flex-1 gap-2 p-0 md:py-2 md:pr-2">
            <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-bg md:rounded-lg md:border md:border-line-2">
              <OfflineBanner />
              <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line-2 px-2 md:hidden">
                <button type="button" aria-label={t("Open menu")} className="flex size-8 items-center justify-center rounded-md text-fg-2 hover:bg-hover" onClick={() => setMobileNav(true)}>
                  <IconMenu2 size={18} />
                </button>
                <span className="flex-1 truncate font-semibold">{current ? t(current.label) : shopName}</span>
                <button type="button" aria-label={t("Search")} className="flex size-8 items-center justify-center rounded-md text-fg-2 hover:bg-hover" onClick={openSearch}>
                  <IconSearch size={18} />
                </button>
              </div>
              <div className="@container min-h-0 flex-1 overflow-y-auto">{children}</div>
            </main>
            {ai.open ? (
              <aside className="animate-slide-in fixed inset-0 z-40 flex flex-col bg-bg md:static md:inset-auto md:z-auto md:w-[420px] md:shrink-0 md:rounded-lg md:border md:border-line-2">
                <AiPanel aiReady={aiReady} onClose={closeAi} />
              </aside>
            ) : null}
          </div>
          {!ai.open ? (
            <button
              type="button"
              onClick={() => openAi()}
              className="fixed right-4 bottom-4 z-30 flex h-11 items-center gap-2 rounded-full bg-accent px-4 font-medium text-white shadow-float hover:bg-accent-hover md:hidden"
            >
              <IconSparkles size={18} /> {t("Ask AI")}
            </button>
          ) : null}
          {searchOpen ? <CommandPalette onClose={() => setSearchOpen(false)} /> : null}
        </div>
      </Context.Provider>
    </ToastProvider>
  );
}

export function PageHeader({ title, icon, children, breadcrumb }: { title: ReactNode; icon?: ReactNode; children?: ReactNode; breadcrumb?: { label: string; href: string } }) {
  return (
    <header className="sticky top-0 z-10 flex min-h-12 flex-wrap items-center gap-2 border-b border-line-2 bg-bg px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {breadcrumb ? (
          <>
            <Link href={breadcrumb.href} className="flex items-center gap-1.5 text-fg-3 hover:text-fg-2">
              {icon}
              {breadcrumb.label}
            </Link>
            <span className="text-fg-4">/</span>
          </>
        ) : (
          icon && <span className="text-fg-3">{icon}</span>
        )}
        <h1 className="truncate font-medium">{title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </header>
  );
}

export function AskAiButton({ prompt, label }: { prompt?: string; label?: string }) {
  const { openAi } = useShell();
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => openAi(prompt)}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 bg-bg px-3 text-[13px] font-medium text-fg-2 hover:bg-hover"
    >
      <IconSparkles size={15} className="text-accent" />
      {label ?? t("Ask AI")}
    </button>
  );
}

export function CloseIcon() {
  return <IconX size={16} />;
}
