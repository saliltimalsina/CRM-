"use client";

import { IconSearch } from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { cx } from "./ui";

// Search box + filter chips that live in the URL, so lists are shareable and survive refresh.
export function ListToolbar({ filters, placeholder = "Search…", children, defaultKey = "all" }: { filters?: { key: string; label: string; count?: number }[]; placeholder?: string; children?: React.ReactNode; defaultKey?: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(params.get("q") ?? "");
  const active = params.get("filter") ?? defaultKey;

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      if (q) next.set("q", q);
      else next.delete("q");
      if (next.toString() !== params.toString()) router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }, 250);
    return () => clearTimeout(timer);
  }, [q, params, pathname, router]);

  const hrefFor = (key: string) => {
    const next = new URLSearchParams(params.toString());
    if (key === defaultKey) next.delete("filter");
    else next.set("filter", key);
    return `${pathname}?${next.toString()}`;
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line-2 px-4 py-2">
      {filters ? (
        <div className="flex flex-wrap items-center gap-1">
          {filters.map((f) => (
            <Link
              key={f.key}
              href={hrefFor(f.key)}
              scroll={false}
              className={cx("flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px]", active === f.key ? "bg-active font-medium text-fg" : "text-fg-2 hover:bg-hover")}
            >
              {f.label}
              {f.count !== undefined ? <span className="text-[11px] text-fg-3">{f.count}</span> : null}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {children}
        <label className="flex h-7 w-48 items-center gap-1.5 rounded-md border border-line-2 px-2 focus-within:border-accent sm:w-60">
          <IconSearch size={14} className="shrink-0 text-fg-3" />
          <input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-fg-4" />
        </label>
      </div>
    </div>
  );
}
