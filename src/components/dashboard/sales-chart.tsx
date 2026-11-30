"use client";

import { useState } from "react";
import { formatAD, formatMoney } from "@/lib/format";

type Point = { date: string; sales: number; received: number };

// Single series (sales per day): no legend, the card title names it.
export function SalesChart({ data }: { data: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const peak = Math.max(...data.map((d) => d.sales), 0);
  const max = Math.max(peak, 1);
  const height = 140;
  const gap = 2;
  const width = 100 / data.length;
  const ticks = peak > 0 ? [max, max / 2] : [];
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="relative" style={{ height }}>
        {ticks.map((t) => (
          <div key={t} className="absolute right-0 left-0 border-t border-dashed border-line-2" style={{ top: height - (t / max) * height }}>
            <span className="absolute -top-2 right-0 bg-bg pl-1 text-[10px] text-fg-4 tabular">{formatMoney(Math.round(t / 100) * 100)}</span>
          </div>
        ))}
        {peak === 0 ? <div className="absolute inset-0 flex items-center justify-center text-[12px] text-fg-3">No sales yet in this period</div> : null}
        <div className="absolute inset-0 flex items-end">
          {data.map((d, i) => {
            const h = d.sales > 0 ? Math.max(3, (d.sales / max) * (height - 4)) : 0;
            return (
              <button
                type="button"
                key={d.date}
                aria-label={`${formatAD(d.date)}: sales ${formatMoney(d.sales)}`}
                className="flex h-full items-end justify-center outline-none"
                style={{ width: `${width}%`, paddingLeft: gap / 2, paddingRight: gap / 2 }}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
              >
                <span
                  className="block w-full max-w-7 rounded-t-[4px] transition-colors"
                  style={{ height: h, background: hover === null || hover === i ? "var(--accent)" : "color-mix(in srgb, var(--accent) 45%, transparent)" }}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-1 flex border-t border-line-2 pt-1 text-[10px] text-fg-3">
        {data.map((d, i) => (
          <span key={d.date} className="text-center" style={{ width: `${width}%` }}>
            {i % 2 === data.length % 2 || i === data.length - 1 ? formatAD(d.date).split(" ")[0] : ""}
          </span>
        ))}
      </div>
      {hover !== null ? (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-line-2 bg-bg px-2 py-1.5 text-[12px] shadow-float"
          style={{ left: `${Math.min(Math.max((hover + 0.5) * width, 15), 85)}%` }}
        >
          <div className="font-medium">{formatAD(data[hover].date, true)}</div>
          <div className="tabular text-fg-2">Sales {formatMoney(data[hover].sales)}</div>
          <div className="tabular text-fg-3">Received {formatMoney(data[hover].received)}</div>
        </div>
      ) : null}
    </div>
  );
}
