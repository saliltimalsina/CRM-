import { IconMapPin, IconNote, IconPhone, IconTruck } from "@tabler/icons-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArchiveSupplierButton, EditSupplierButton, PaySupplierButton, PurchasePayButton } from "@/components/forms/khata-forms";
import { PageHeader } from "@/components/shell";
import { Avatar, Table, Tabs, Tag, Td, Th } from "@/components/ui";
import { formatAD, formatBS, formatMoney } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { getSupplier, listPurchases, supplierLedger } from "@/lib/services/suppliers";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Supplier" };

export default async function SupplierPage(props: PageProps<"/suppliers/[id]">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const { id } = await props.params;
  const sp = await props.searchParams;
  const supplier = getSupplier(user.shopId, Number(id));
  if (!supplier || supplier.archived) notFound();
  const tab = sp.tab === "purchases" ? "purchases" : "khata";
  const ledger = supplierLedger(user.shopId, supplier.id);
  const purchases = listPurchases(user.shopId, { supplierId: supplier.id, limit: 500 });

  return (
    <>
      <PageHeader title={supplier.name} breadcrumb={{ label: t("Suppliers"), href: "/products?tab=suppliers" }} icon={<IconTruck size={16} />}>
        {supplier.balance > 0 ? <PaySupplierButton supplierId={supplier.id} balance={supplier.balance} /> : null}
      </PageHeader>

      <div className="grid @5xl:grid-cols-[300px_1fr]">
        <aside className="flex flex-col gap-4 border-b border-line-2 p-4 @5xl:min-h-[calc(100dvh-64px)] @5xl:border-r @5xl:border-b-0">
          <div className="flex items-center gap-3">
            <Avatar name={supplier.name} size={40} square />
            <div className="min-w-0">
              <div className="truncate text-[16px] font-semibold">{supplier.name}</div>
              <div className="text-[12px] text-fg-3">{t("Supplier")}</div>
            </div>
          </div>
          <div>
            <Tag tone={supplier.balance > 0 ? "orange" : "green"}>{supplier.balance > 0 ? t("You owe money") : t("Settled")}</Tag>
          </div>
          <dl className="flex flex-col gap-2.5 text-[13px]">
            <div className="flex items-center gap-2">
              <IconPhone size={15} className="text-fg-3" />
              {supplier.phone ? <a href={`tel:${supplier.phone}`} className="hover:underline">{supplier.phone}</a> : <span className="text-fg-4">{t("No phone")}</span>}
            </div>
            <div className="flex items-center gap-2">
              <IconMapPin size={15} className="text-fg-3" />
              {supplier.address ?? <span className="text-fg-4">{t("No address")}</span>}
            </div>
            <div className="flex items-start gap-2">
              <IconNote size={15} className="mt-0.5 shrink-0 text-fg-3" />
              {supplier.notes ? <span className="whitespace-pre-wrap">{supplier.notes}</span> : <span className="text-fg-4">{t("No notes")}</span>}
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <EditSupplierButton supplier={supplier} />
            {user.role === "owner" && supplier.balance === 0 ? <ArchiveSupplierButton id={supplier.id} /> : null}
          </div>
        </aside>

        <section className="min-w-0">
          <div className="grid grid-cols-3 border-b border-line-2">
            <div className="px-4 py-3">
              <div className="text-[12px] text-fg-3">{t("Total bought")}</div>
              <div className="tabular text-[20px] font-semibold">{formatMoney(supplier.total_purchases)}</div>
            </div>
            <div className="border-l border-line-2 px-4 py-3">
              <div className="text-[12px] text-fg-3">{t("Paid")}</div>
              <div className="tabular text-[20px] font-semibold text-success">{formatMoney(supplier.total_paid)}</div>
            </div>
            <div className="border-l border-line-2 px-4 py-3">
              <div className="text-[12px] text-fg-3">{t("You owe")}</div>
              <div className={`tabular text-[20px] font-semibold ${supplier.balance > 0 ? "text-danger" : ""}`} data-testid="supplier-balance">
                {formatMoney(supplier.balance)}
              </div>
            </div>
          </div>
          <Tabs
            active={tab}
            items={[
              { key: "khata", label: t("Khata"), href: `/suppliers/${supplier.id}`, count: ledger.length },
              { key: "purchases", label: t("Purchases"), href: `/suppliers/${supplier.id}?tab=purchases`, count: purchases.length },
            ]}
          />
          {tab === "khata" ? (
            ledger.length === 0 ? (
              <div className="p-8 text-center text-fg-3">{t("No purchases or payments yet.")}</div>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Date")}</Th>
                    <Th>{t("Details")}</Th>
                    <Th align="right">{t("Bought")}</Th>
                    <Th align="right">{t("Paid")}</Th>
                    <Th align="right">{t("You owe")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {[...ledger].reverse().map((entry) => (
                    <tr key={`${entry.kind}-${entry.id}`} className="hover:bg-hover">
                      <Td className="text-fg-2">
                        {formatAD(entry.date)}
                        <div className="text-[11px] text-fg-3">{formatBS(entry.date)}</div>
                      </Td>
                      <Td className="max-w-[360px] truncate whitespace-normal">{entry.description}</Td>
                      <Td align="right">{entry.bought ? formatMoney(entry.bought) : ""}</Td>
                      <Td align="right" className="text-success">{entry.paid ? formatMoney(entry.paid) : ""}</Td>
                      <Td align="right" className={entry.balance > 0 ? "font-medium" : "text-fg-3"}>{formatMoney(entry.balance)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("No.")}</Th>
                  <Th>{t("Date")}</Th>
                  <Th>{t("Items")}</Th>
                  <Th align="right">{t("Total")}</Th>
                  <Th align="right">{t("To pay")}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id} className="hover:bg-hover">
                    <Td className="font-medium">{p.number}</Td>
                    <Td className="text-fg-2">{formatAD(p.date, true)}</Td>
                    <Td className="max-w-[280px] truncate text-fg-2">{p.items ?? p.note}</Td>
                    <Td align="right">{formatMoney(p.total)}</Td>
                    <Td align="right" className={p.due > 0 ? "text-danger" : "text-fg-3"}>{p.due > 0 ? formatMoney(p.due) : "—"}</Td>
                    <Td>{p.due > 0 ? <PurchasePayButton purchaseId={p.id} due={p.due} /> : null}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="px-4 py-3 text-[12px] text-fg-3">
            <Link href="/products?tab=purchases" className="hover:underline">
              {t("All stock purchases")} →
            </Link>
          </p>
        </section>
      </div>
    </>
  );
}
