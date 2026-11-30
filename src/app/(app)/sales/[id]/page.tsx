import { IconBrandWhatsapp, IconDownload, IconFileText, IconPaperclip, IconPrinter, IconReceipt, IconReceipt2, IconSparkles } from "@tabler/icons-react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReturnButton, SalePaymentButton, VoidSaleButton } from "@/components/buttons";
import { PageHeader } from "@/components/shell";
import { SALE_STATUS_LABEL, SALE_STATUS_TONE } from "@/components/status";
import { Card, SectionTitle, Table, Tag, Td, Th } from "@/components/ui";
import { appUrl, saleShareText } from "@/lib/bills";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/constants";
import { formatAD, formatBS, formatMoney, formatQty, whatsappLink } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { getSale } from "@/lib/services/sales";
import { getShop } from "@/lib/services/shop";
import { requireUser } from "@/lib/session";

export default async function SalePage(props: PageProps<"/sales/[id]">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const { id } = await props.params;
  const sale = getSale(user.shopId, Number(id));
  if (!sale) notFound();
  const shop = getShop(user.shopId);
  const h = await headers();
  const origin = h.get("host") ? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}` : null;
  const shareLink = appUrl(`/share/${sale.share_token}`, origin);
  const canReturn = !sale.voided && sale.kind === "sale" && sale.items.some((i) => i.qty - i.returned_qty > 0);

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {sale.number}
            <Tag tone={SALE_STATUS_TONE[sale.status]}>{t(SALE_STATUS_LABEL[sale.status])}</Tag>
            {sale.kind === "opening" ? <Tag tone="purple">{t("Old udhaaro")}</Tag> : null}
            {sale.source === "ai" ? (
              <Tag tone="blue">
                <IconSparkles size={11} /> AI
              </Tag>
            ) : null}
          </span>
        }
        breadcrumb={{ label: t("Sales"), href: "/sales" }}
        icon={<IconReceipt size={16} />}
      >
        {!sale.voided ? (
          <a
            href={whatsappLink(sale.customer_phone, saleShareText(shop.name, sale, shareLink))}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 font-medium text-success hover:bg-success-soft"
          >
            <IconBrandWhatsapp size={15} /> {t("Share")}
          </a>
        ) : null}
        <a href={`/api/pdf/sale/${sale.id}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
          <IconPrinter size={15} /> PDF
        </a>
        <a href={`/print/sale/${sale.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
          <IconReceipt2 size={15} /> {t("Receipt")}
        </a>
        {canReturn ? <ReturnButton saleId={sale.id} items={sale.items} canRefund={sale.paid > 0} walkIn={!sale.customer_id} /> : null}
        {!sale.voided && sale.due > 0 ? <SalePaymentButton saleId={sale.id} due={sale.due} /> : null}
      </PageHeader>

      <div className="mx-auto grid max-w-5xl gap-5 p-4 @3xl:grid-cols-[1fr_280px] md:p-6">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line-2 p-4">
              <div>
                <div className="text-[12px] text-fg-3">Customer</div>
                {sale.customer_id ? (
                  <Link href={`/customers/${sale.customer_id}`} className="text-[15px] font-semibold hover:underline">
                    {sale.customer_name}
                  </Link>
                ) : (
                  <div className="text-[15px] font-semibold">Walk-in customer</div>
                )}
                {sale.customer_phone ? <div className="text-fg-3">{sale.customer_phone}</div> : null}
              </div>
              <div className="text-right">
                <div className="text-[12px] text-fg-3">Date</div>
                <div className="font-medium">{formatAD(sale.date, true)}</div>
                <div className="text-[12px] text-fg-3">{formatBS(sale.date)} BS</div>
              </div>
            </div>
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th align="right">Qty</Th>
                  <Th align="right">Rate</Th>
                  <Th align="right">Amount</Th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map((item) => (
                  <tr key={item.id}>
                    <Td>
                      {item.product_id ? <Link href={`/products/${item.product_id}`} className="hover:underline">{item.name}</Link> : item.name}
                      {item.returned_qty ? <span className="ml-2 text-[12px] text-warning">{formatQty(item.returned_qty)} returned</span> : null}
                      {item.discount ? <div className="text-[12px] text-fg-3">Discount {formatMoney(item.discount)}</div> : null}
                    </Td>
                    <Td align="right">
                      {formatQty(item.qty)} {item.unit && item.unit !== "pcs" ? item.unit : ""}
                    </Td>
                    <Td align="right">{formatMoney(item.unit_price)}</Td>
                    <Td align="right" className="font-medium">{formatMoney(item.amount)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="ml-auto flex max-w-xs flex-col gap-1.5 p-4">
              {sale.discount ? (
                <>
                  <div className="flex justify-between text-fg-2"><span>Subtotal</span><span className="tabular">{formatMoney(sale.subtotal)}</span></div>
                  <div className="flex justify-between text-fg-2"><span>Discount</span><span className="tabular">-{formatMoney(sale.discount)}</span></div>
                </>
              ) : null}
              <div className="flex justify-between text-[15px] font-semibold"><span>Total</span><span className="tabular">{formatMoney(sale.total)}</span></div>
              {sale.returned ? <div className="flex justify-between text-fg-2"><span>Returned</span><span className="tabular">-{formatMoney(sale.returned)}</span></div> : null}
              <div className="flex justify-between text-success"><span>Paid</span><span className="tabular">{formatMoney(sale.paid)}</span></div>
              {sale.due > 0 ? (
                <div className="flex justify-between rounded-md bg-danger-soft px-2 py-1 font-semibold text-danger"><span>Remaining</span><span className="tabular" data-testid="sale-due">{formatMoney(sale.due)}</span></div>
              ) : sale.due < 0 ? (
                <div className="flex justify-between text-fg-2"><span>Kept as advance</span><span className="tabular">{formatMoney(-sale.due)}</span></div>
              ) : null}
            </div>
          </Card>
          {sale.note ? (
            <Card className="p-4">
              <SectionTitle>Note</SectionTitle>
              <p className="whitespace-pre-wrap text-fg-2">{sale.note}</p>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <SectionTitle>Payments</SectionTitle>
            <Card>
              {sale.payments.length === 0 ? (
                <div className="p-4 text-fg-3">No payment yet.</div>
              ) : (
                <ul>
                  {sale.payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between border-b border-line px-3 py-2 last:border-b-0">
                      <div>
                        <div className={p.amount < 0 ? "text-danger" : ""}>{p.amount < 0 ? "Refund" : p.method === "advance" ? "From advance" : PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method}</div>
                        <div className="text-[12px] text-fg-3">{formatAD(p.date, true)}{p.note && p.method !== "advance" ? ` · ${p.note}` : ""}</div>
                      </div>
                      <span className="tabular font-medium">{formatMoney(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {sale.returns.length ? (
            <div>
              <SectionTitle>Returns</SectionTitle>
              <Card>
                <ul>
                  {sale.returns.map((r) => (
                    <li key={r.id} className="border-b border-line px-3 py-2 last:border-b-0">
                      <div className="flex justify-between"><span>{r.items}</span><span className="tabular">{formatMoney(r.amount)}</span></div>
                      <div className="text-[12px] text-fg-3">{formatAD(r.date, true)}{r.reason ? ` · ${r.reason}` : ""}</div>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          ) : null}
          {sale.file_id ? (
            <a href={`/api/files/${sale.file_id}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border border-line-2 px-3 py-2 text-fg-2 hover:bg-hover">
              <IconPaperclip size={15} /> Original photo / file
            </a>
          ) : null}
          <div className="flex flex-col gap-2 rounded-lg border border-line-2 p-3">
            <div className="flex items-center gap-2 text-[12px] text-fg-3"><IconFileText size={14} /> Customer link (no login needed)</div>
            <a href={shareLink} target="_blank" rel="noreferrer" className="truncate text-[12px] text-accent hover:underline">{shareLink}</a>
            <a href={`/api/pdf/sale/${sale.id}?download=1`} className="flex items-center gap-1.5 text-[12px] text-fg-2 hover:underline"><IconDownload size={13} /> Download PDF</a>
          </div>
          {user.role === "owner" && !sale.voided && sale.returns.length === 0 ? <VoidSaleButton saleId={sale.id} /> : null}
        </div>
      </div>
    </>
  );
}
