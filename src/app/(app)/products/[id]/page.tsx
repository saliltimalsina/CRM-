import { IconBox } from "@tabler/icons-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EditProductButton } from "@/components/buttons";
import { DangerAction } from "@/components/forms/simple-forms";
import { PageHeader } from "@/components/shell";
import { Card, SectionTitle, Stat, Table, Tag, Td, Th } from "@/components/ui";
import { formatAD, formatMoney, formatQty } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { getProduct, listProducts, productHistory } from "@/lib/services/products";
import { requireUser } from "@/lib/session";

export default async function ProductPage(props: PageProps<"/products/[id]">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const { id } = await props.params;
  const product = getProduct(user.shopId, Number(id));
  if (!product || product.archived) notFound();
  const stats = listProducts(user.shopId).find((p) => p.id === product.id)!;
  const history = productHistory(user.shopId, product.id);
  const owner = user.role === "owner";
  const margin = product.sell_price > 0 && product.cost_price > 0 ? Math.round(((product.sell_price - product.cost_price) / product.sell_price) * 100) : null;
  return (
    <>
      <PageHeader title={product.name} breadcrumb={{ label: t("Products"), href: "/products" }} icon={<IconBox size={16} />}>
        <EditProductButton product={owner ? product : { ...product, cost_price: 0 }} showCost={owner} />
        {owner ? <DangerAction kind="archiveProduct" id={product.id} label={t("Remove")} question={t("Remove product?")} /> : null}
      </PageHeader>
      <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4 md:p-6">
        <Card className="grid grid-cols-2 @3xl:grid-cols-4 @3xl:divide-x @3xl:divide-line-2">
          <Stat
            label={t("Selling price")}
            value={formatMoney(product.sell_price)}
            hint={product.pack_unit && product.pack_size ? `/${product.unit} · 1 ${product.pack_unit} = ${formatQty(product.pack_size)} ${product.unit}` : `/${product.unit}`}
          />
          {owner ? <Stat label={t("Cost price")} value={product.cost_price ? formatMoney(product.cost_price) : "—"} hint={margin !== null ? t("{n}% margin", { n: margin }) : undefined} /> : <Stat label={t("Unit")} value={product.unit} />}
          <Stat label={t("In stock")} value={`${formatQty(product.stock)} ${product.unit}`} hint={stats.is_low ? t("Running low") : t("Alert below {qty}", { qty: formatQty(stats.threshold) })} tone={stats.is_low ? "danger" : undefined} />
          <Stat label={t("Sold in 30 days")} value={formatQty(stats.sold_qty_30d)} />
        </Card>
        {product.aliases ? (
          <div className="flex flex-wrap items-center gap-1.5 text-fg-3">
            {t("Also called:")} {product.aliases.split(",").map((a) => <Tag key={a}>{a.trim()}</Tag>)}
          </div>
        ) : null}
        <div>
          <SectionTitle>{t("Stock movements")}</SectionTitle>
          <Card>
            {history.length === 0 ? (
              <div className="p-6 text-center text-fg-3">{t("No sales or purchases yet.")}</div>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Type</Th>
                    <Th>Ref</Th>
                    <Th>Customer / supplier</Th>
                    <Th align="right">Qty</Th>
                    <Th align="right">Amount</Th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h, i) => (
                    <tr key={i}>
                      <Td className="text-fg-2">{formatAD(h.date, true)}</Td>
                      <Td>
                        <Tag tone={h.kind === "sale" ? "blue" : h.kind === "purchase" ? "green" : "orange"}>{h.kind === "sale" ? "Sold" : h.kind === "purchase" ? "Bought" : "Returned"}</Tag>
                      </Td>
                      <Td>{h.kind === "purchase" ? h.ref : <Link href={`/sales/${h.ref_id}`} className="hover:underline">{h.ref}</Link>}</Td>
                      <Td className="text-fg-2">{h.party ?? "—"}</Td>
                      <Td align="right" className={h.qty < 0 ? "text-danger" : "text-success"}>{h.qty > 0 ? "+" : ""}{formatQty(h.qty)}</Td>
                      <Td align="right">{formatMoney(h.amount)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
