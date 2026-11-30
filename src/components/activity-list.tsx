import { IconBox, IconCash, IconFileDescription, IconReceipt, IconRotate, IconSparkles, IconTruck, IconUser, IconWallet, IconSettings, IconAlertTriangle } from "@tabler/icons-react";
import Link from "next/link";
import type { ActivityRow } from "@/lib/services/reports";
import { relativeTime } from "@/lib/format";

const ICONS: Record<string, typeof IconBox> = {
  sale: IconReceipt,
  payment: IconCash,
  return: IconRotate,
  customer: IconUser,
  product: IconBox,
  purchase: IconTruck,
  quotation: IconFileDescription,
  expense: IconWallet,
  supplier: IconTruck,
  shop: IconSettings,
  user: IconUser,
};

function hrefFor(row: ActivityRow) {
  if (row.entity === "sale" || row.entity === "return" || (row.entity === "payment" && row.entity_id)) return row.entity_id ? `/sales/${row.entity_id}` : null;
  if (row.entity === "customer" && row.entity_id) return `/customers/${row.entity_id}`;
  if (row.entity === "payment" && row.customer_id) return `/customers/${row.customer_id}`;
  if (row.entity === "product" && row.entity_id) return `/products/${row.entity_id}`;
  if (row.entity === "quotation" && row.entity_id) return `/quotations/${row.entity_id}`;
  if (row.entity === "expense") return "/expenses";
  if (row.entity === "purchase") return "/products?tab=purchases";
  return null;
}

export function ActivityList({ rows, empty = "Nothing has happened yet." }: { rows: ActivityRow[]; empty?: string }) {
  if (!rows.length) return <div className="px-1 py-6 text-center text-fg-3">{empty}</div>;
  return (
    <ol className="relative flex flex-col">
      {rows.map((row, index) => {
        const Icon = row.action === "low_stock" ? IconAlertTriangle : (ICONS[row.entity] ?? IconReceipt);
        const href = hrefFor(row);
        const body = (
          <>
            <span className="text-fg">{row.message}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-fg-3">
              {relativeTime(row.created_at)}
              {row.user_name ? <> · {row.user_name}</> : null}
              {row.source === "ai" ? (
                <span className="inline-flex items-center gap-0.5 text-accent">
                  · <IconSparkles size={11} /> AI
                </span>
              ) : null}
            </span>
          </>
        );
        return (
          <li key={row.id} className="relative flex gap-3 pb-3">
            {index < rows.length - 1 ? <span className="absolute top-6 bottom-0 left-[11px] w-px bg-line-2" /> : null}
            <span className={`relative z-[1] flex size-6 shrink-0 items-center justify-center rounded-full border border-line-2 bg-bg ${row.action === "low_stock" ? "text-warning" : "text-fg-3"}`}>
              <Icon size={13} stroke={1.8} />
            </span>
            {href ? (
              <Link href={href} className="flex min-w-0 flex-col rounded py-0.5 hover:opacity-80">
                {body}
              </Link>
            ) : (
              <div className="flex min-w-0 flex-col py-0.5">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
