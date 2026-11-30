import { IconBrandWhatsapp, IconFileDescription, IconPrinter } from "@tabler/icons-react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConvertQuotationButton } from "@/components/buttons";
import { DangerAction } from "@/components/forms/simple-forms";
import { PageHeader } from "@/components/shell";
import { QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE } from "@/components/status";
import { Card, Table, Tag, Td, Th } from "@/components/ui";
import { appUrl, quotationShareText } from "@/lib/bills";
import { formatAD, formatBS, formatMoney, formatQty, todayISO, whatsappLink } from "@/lib/format";
import { getQuotation } from "@/lib/services/quotations";
import { getShop } from "@/lib/services/shop";
import { makeT } from "@/lib/i18n";
import { requireUser } from "@/lib/session";

export default async function QuotationPage(props: PageProps<"/quotations/[id]">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const { id } = await props.params;
  const q = getQuotation(user.shopId, Number(id));
  if (!q) notFound();
  const shop = getShop(user.shopId);
  const h = await headers();
  const origin = h.get("host") ? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}` : null;
  const link = appUrl(`/share/${q.share_token}`, origin);
  const expired = q.status === "open" && q.valid_until && q.valid_until < todayISO();
  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {q.number}
            <Tag tone={QUOTE_STATUS_TONE[q.status]}>{t(QUOTE_STATUS_LABEL[q.status])}</Tag>
            {expired ? <Tag tone="red">{t("Expired")}</Tag> : null}
          </span>
        }
        breadcrumb={{ label: t("Quotations"), href: "/quotations" }}
        icon={<IconFileDescription size={16} />}
      >
        <a href={whatsappLink(q.customer_phone, quotationShareText(shop.name, q, link))} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 font-medium text-success hover:bg-success-soft">
          <IconBrandWhatsapp size={15} /> {t("Share")}
        </a>
        <a href={`/api/pdf/quotation/${q.id}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
          <IconPrinter size={15} /> PDF
        </a>
        {q.status === "open" && user.role === "owner" ? <DangerAction kind="cancelQuotation" id={q.id} label={t("Cancel")} question="Cancel quotation?" /> : null}
        {q.status === "open" ? <ConvertQuotationButton id={q.id} total={q.total} /> : null}
        {q.converted_sale_id ? (
          <Link href={`/sales/${q.converted_sale_id}`} className="inline-flex h-8 items-center rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
            Open sale {q.converted_sale_number}
          </Link>
        ) : null}
      </PageHeader>
      <div className="mx-auto max-w-4xl p-4 md:p-6">
        <Card>
          <div className="flex flex-wrap justify-between gap-3 border-b border-line-2 p-4">
            <div>
              <div className="text-[12px] text-fg-3">{t("Prepared for")}</div>
              <div className="text-[15px] font-semibold">{q.customer_id ? <Link href={`/customers/${q.customer_id}`} className="hover:underline">{q.customer_name}</Link> : q.customer_name ?? "—"}</div>
            </div>
            <div className="text-right">
              <div className="text-[12px] text-fg-3">Date · valid until</div>
              <div className="font-medium">{formatAD(q.date, true)} · {q.valid_until ? formatAD(q.valid_until, true) : "—"}</div>
              <div className="text-[12px] text-fg-3">{formatBS(q.date)} BS</div>
            </div>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>{t("Item")}</Th>
                <Th align="right">{t("Qty")}</Th>
                <Th align="right">{t("Rate")}</Th>
                <Th align="right">{t("Amount")}</Th>
              </tr>
            </thead>
            <tbody>
              {q.items.map((i) => (
                <tr key={i.id}>
                  <Td>{i.name}{i.discount ? <div className="text-[12px] text-fg-3">Discount {formatMoney(i.discount)}</div> : null}</Td>
                  <Td align="right">{formatQty(i.qty)}</Td>
                  <Td align="right">{formatMoney(i.unit_price)}</Td>
                  <Td align="right" className="font-medium">{formatMoney(i.amount)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="ml-auto flex max-w-xs flex-col gap-1.5 p-4">
            {q.discount ? <div className="flex justify-between text-fg-2"><span>{t("Discount")}</span><span className="tabular">-{formatMoney(q.discount)}</span></div> : null}
            <div className="flex justify-between text-[15px] font-semibold"><span>{t("Total")}</span><span className="tabular">{formatMoney(q.total)}</span></div>
          </div>
          {q.note ? <p className="border-t border-line-2 p-4 text-fg-2">{q.note}</p> : null}
        </Card>
      </div>
    </>
  );
}
