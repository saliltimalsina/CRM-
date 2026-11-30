import { IconDownload, IconPlus, IconReceipt, IconSparkles } from "@tabler/icons-react";
import Link from "next/link";
import { ListToolbar } from "@/components/list-toolbar";
import { AskAiButton, PageHeader } from "@/components/shell";
import { SALE_STATUS_LABEL, SALE_STATUS_TONE } from "@/components/status";
import { ButtonLink, EmptyState, Table, Tag, Td, Th } from "@/components/ui";
import { formatAD, formatMoney } from "@/lib/format";
import { listSales, type SaleStatus } from "@/lib/services/sales";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Sales" };

export default async function SalesPage(props: PageProps<"/sales">) {
  const user = await requireUser();
  const sp = await props.searchParams;
  const status = (["paid", "partial", "unpaid", "voided"].includes(String(sp.filter)) ? sp.filter : "all") as SaleStatus | "all";
  const q = typeof sp.q === "string" ? sp.q : "";
  const all = listSales(user.shopId, { search: q });
  const rows = status === "all" ? all : status === "voided" ? listSales(user.shopId, { status: "voided", search: q }) : all.filter((s) => s.status === status);
  const count = (s: SaleStatus) => all.filter((x) => x.status === s).length;
  const total = rows.reduce((s, r) => s + r.total, 0);
  const due = rows.reduce((s, r) => s + Math.max(0, r.due), 0);

  return (
    <>
      <PageHeader title="Sales" icon={<IconReceipt size={16} />}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download, not a page */}
        <a href="/api/export/sales" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-2 hover:bg-hover">
          <IconDownload size={15} /> <span className="hidden sm:inline">Export</span>
        </a>
        <AskAiButton label="Sale from photo / text" />
        <ButtonLink href="/sales/new" variant="primary">
          <IconPlus size={15} /> New sale
        </ButtonLink>
      </PageHeader>
      <ListToolbar
        placeholder="Bill no, customer, item"
        filters={[
          { key: "all", label: "All", count: all.length },
          { key: "unpaid", label: "Unpaid", count: count("unpaid") },
          { key: "partial", label: "Partly paid", count: count("partial") },
          { key: "paid", label: "Paid", count: count("paid") },
          { key: "voided", label: "Cancelled" },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<IconReceipt size={32} />} title={q || status !== "all" ? "No bills match" : "No sales yet"} description="Record a sale with the form, or just tell the AI: “Ram lai 2 shirt 4000, 1000 diyo”." action={<ButtonLink href="/sales/new" variant="primary">New sale</ButtonLink>} />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Bill</Th>
              <Th>Date</Th>
              <Th>Customer</Th>
              <Th>Items</Th>
              <Th align="right">Amount</Th>
              <Th align="right">Paid</Th>
              <Th align="right">Remaining</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-hover">
                <Td>
                  <Link href={`/sales/${s.id}`} className="flex items-center gap-1 font-medium hover:underline">
                    {s.number}
                    {s.source === "ai" ? <IconSparkles size={12} className="text-accent" aria-label="Made with AI" /> : null}
                  </Link>
                </Td>
                <Td className="text-fg-2">{formatAD(s.date)}</Td>
                <Td>{s.customer_id ? <Link href={`/customers/${s.customer_id}`} className="hover:underline">{s.customer_name}</Link> : <span className="text-fg-3">Walk-in</span>}</Td>
                <Td className="max-w-[240px] truncate text-fg-2">{s.item_summary}</Td>
                <Td align="right" className="font-medium">{formatMoney(s.total)}</Td>
                <Td align="right" className="text-fg-2">{formatMoney(s.paid)}</Td>
                <Td align="right" className={s.due > 0 ? "text-danger" : "text-fg-3"}>{s.due > 0 ? formatMoney(s.due) : "—"}</Td>
                <Td>
                  <Tag tone={SALE_STATUS_TONE[s.status]}>{SALE_STATUS_LABEL[s.status]}</Tag>
                </Td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <Td className="font-medium">{rows.length} bills</Td>
              <Td />
              <Td />
              <Td />
              <Td align="right" className="font-semibold">{formatMoney(total)}</Td>
              <Td />
              <Td align="right" className="font-semibold text-danger">{due ? formatMoney(due) : ""}</Td>
              <Td />
            </tr>
          </tfoot>
        </Table>
      )}
    </>
  );
}
