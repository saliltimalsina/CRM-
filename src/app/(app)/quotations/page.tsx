import { IconFileDescription, IconPlus, IconSparkles } from "@tabler/icons-react";
import Link from "next/link";
import { ListToolbar } from "@/components/list-toolbar";
import { AskAiButton, PageHeader } from "@/components/shell";
import { QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE } from "@/components/status";
import { ButtonLink, EmptyState, Table, Tag, Td, Th } from "@/components/ui";
import { formatAD, formatMoney, todayISO } from "@/lib/format";
import { listQuotations, type Quotation } from "@/lib/services/quotations";
import { makeT } from "@/lib/i18n";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Quotations" };

export default async function QuotationsPage(props: PageProps<"/quotations">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const sp = await props.searchParams;
  const status = (["open", "converted", "cancelled"].includes(String(sp.filter)) ? sp.filter : "all") as Quotation["status"] | "all";
  const q = typeof sp.q === "string" ? sp.q : "";
  const all = listQuotations(user.shopId);
  const rows = listQuotations(user.shopId, { status, search: q });
  const today = todayISO();
  return (
    <>
      <PageHeader title={t("Quotations")} icon={<IconFileDescription size={16} />}>
        <AskAiButton label={t("Quote from text")} prompt={undefined} />
        <ButtonLink href="/quotations/new" variant="primary">
          <IconPlus size={15} /> {t("New quotation")}
        </ButtonLink>
      </PageHeader>
      <ListToolbar
        placeholder={t("Number or customer")}
        filters={[
          { key: "all", label: t("All"), count: all.length },
          { key: "open", label: t("Open"), count: all.filter((x) => x.status === "open").length },
          { key: "converted", label: t("Sold"), count: all.filter((x) => x.status === "converted").length },
          { key: "cancelled", label: t("Cancelled") },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<IconFileDescription size={32} />} title={t("No quotations")} description={t("Prepare a price estimate, share it on WhatsApp, and turn it into a sale with one tap when the customer agrees.")} action={<ButtonLink href="/quotations/new" variant="primary">{t("New quotation")}</ButtonLink>} />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("No.")}</Th>
              <Th>{t("Date")}</Th>
              <Th>{t("Customer")}</Th>
              <Th>{t("Items")}</Th>
              <Th align="right">{t("Amount")}</Th>
              <Th>{t("Valid until")}</Th>
              <Th>{t("Status")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-hover">
                <Td>
                  <Link href={`/quotations/${r.id}`} className="flex items-center gap-1 font-medium hover:underline">
                    {r.number}
                    {r.source === "ai" ? <IconSparkles size={12} className="text-accent" /> : null}
                  </Link>
                </Td>
                <Td className="text-fg-2">{formatAD(r.date)}</Td>
                <Td>{r.customer_name ?? <span className="text-fg-3">—</span>}</Td>
                <Td className="max-w-[240px] truncate text-fg-2">{r.item_summary}</Td>
                <Td align="right" className="font-medium">{formatMoney(r.total)}</Td>
                <Td className={r.status === "open" && r.valid_until && r.valid_until < today ? "text-danger" : "text-fg-2"}>{r.valid_until ? formatAD(r.valid_until) : "—"}</Td>
                <Td>
                  <Tag tone={QUOTE_STATUS_TONE[r.status]}>{t(QUOTE_STATUS_LABEL[r.status])}</Tag>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
