"use client";

import { IconBox, IconFileDescription, IconPlus, IconReceipt, IconSearch, IconSparkles, IconUser, IconWallet } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatMoney } from "@/lib/format";
import { useT } from "./i18n";
import { useShell } from "./shell";
import { cx } from "./ui";

type Result = { customers: { id: number; name: string; phone: string | null }[]; products: { id: number; name: string; stock: number; sell_price: number }[]; sales: { id: number; number: string; total: number; date: string; customer_name: string | null }[] };
type Item = { key: string; group: string; label: ReactNode; hint?: string; icon: ReactNode; run: () => void };

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const { openAi } = useShell();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result>({ customers: [], products: [], sales: [] });
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    if (!query.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => data && setResults(data))
        .catch(() => {});
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    const q = query.trim();
    const found = q ? results : { customers: [], products: [], sales: [] };
    for (const c of found.customers) list.push({ key: `c${c.id}`, group: "Customers", label: c.name, hint: c.phone ?? undefined, icon: <IconUser size={16} />, run: () => go(`/customers/${c.id}`) });
    for (const p of found.products) list.push({ key: `p${p.id}`, group: "Products", label: p.name, hint: `${formatMoney(p.sell_price)} · ${p.stock} in stock`, icon: <IconBox size={16} />, run: () => go(`/products/${p.id}`) });
    for (const s of found.sales) list.push({ key: `s${s.id}`, group: "Sales", label: `${s.number} · ${s.customer_name ?? "Walk-in"}`, hint: formatMoney(s.total), icon: <IconReceipt size={16} />, run: () => go(`/sales/${s.id}`) });
    const actions: Item[] = [
      { key: "new-sale", group: "Create", label: "New sale", icon: <IconPlus size={16} />, run: () => go("/sales/new") },
      { key: "new-customer", group: "Create", label: "New customer", icon: <IconUser size={16} />, run: () => go("/customers?new=1") },
      { key: "new-product", group: "Create", label: "New product", icon: <IconBox size={16} />, run: () => go("/products?new=1") },
      { key: "new-quote", group: "Create", label: "New quotation", icon: <IconFileDescription size={16} />, run: () => go("/quotations/new") },
      { key: "new-expense", group: "Create", label: "New expense", icon: <IconWallet size={16} />, run: () => go("/expenses?new=1") },
    ];
    const filtered = q ? actions.filter((a) => String(a.label).toLowerCase().includes(q.toLowerCase())) : actions;
    // Enter opens the best match; with no match it asks the AI.
    const ask: Item[] = q ? [{ key: "ai", group: "AI", label: <>Ask AI: “{q}”</>, icon: <IconSparkles size={16} className="text-accent" />, run: () => (onClose(), openAi(q)) }] : [];
    return [...list, ...ask, ...filtered];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, results]);

  const active = Math.min(index, Math.max(items.length - 1, 0));
  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div className="animate-fade-in w-full max-w-lg overflow-hidden rounded-xl border border-line-2 bg-bg shadow-float" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <div className="flex h-11 items-center gap-2 border-b border-line-2 px-3">
          <IconSearch size={16} className="text-fg-3" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setResults({ customers: [], products: [], sales: [] });
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                items[active]?.run();
              }
            }}
            placeholder={t("Search customers, products, bills… or ask AI")}
            className="h-full flex-1 bg-transparent text-[14px] outline-none placeholder:text-fg-4"
          />
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-1">
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {header ? <div className="px-2 pt-2 pb-1 text-[11px] font-semibold text-fg-3">{typeof header === "string" ? t(header) : header}</div> : null}
                <button
                  type="button"
                  onMouseEnter={() => setIndex(i)}
                  onClick={item.run}
                  className={cx("flex h-9 w-full items-center gap-2 rounded-md px-2 text-left", i === active ? "bg-hover" : "")}
                >
                  <span className="text-fg-3">{item.icon}</span>
                  <span className="flex-1 truncate">{item.group === "Create" && typeof item.label === "string" ? t(item.label) : item.label}</span>
                  {item.hint ? <span className="truncate text-[12px] text-fg-3">{item.hint}</span> : null}
                </button>
              </div>
            );
          })}
          {query.trim() && !results.customers.length && !results.products.length && !results.sales.length ? <div className="px-2 py-3 text-fg-3">{t("No matches. Press Enter to ask AI.")}</div> : null}
        </div>
      </div>
    </div>
  );
}
