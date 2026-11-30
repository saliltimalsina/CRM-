import { IconAlertTriangle, IconBox, IconDownload, IconSparkles } from "@tabler/icons-react";
import Link from "next/link";
import { NewProductButton, NewPurchaseButton } from "@/components/buttons";
import { NewSupplierButton, PurchasePayButton } from "@/components/forms/khata-forms";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/shell";
import { EmptyState, Table, Tabs, Tag, Td, Th } from "@/components/ui";
import { formatAD, formatMoney, formatQty } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { listProducts } from "@/lib/services/products";
import { listPurchases, listSuppliers, totalPayable } from "@/lib/services/suppliers";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Products" };

export default async function ProductsPage(props: PageProps<"/products">) {
  const user = await requireUser();
  const sp = await props.searchParams;
  const tab = sp.tab === "purchases" || sp.tab === "suppliers" ? sp.tab : "products";
  const q = typeof sp.q === "string" ? sp.q : "";
  const filter = sp.filter === "low" ? "low" : "all";
  const owner = user.role === "owner";
  const t = makeT(user.language);
  const allProducts = listProducts(user.shopId);
  const products = listProducts(user.shopId, { search: q, filter });
  const suppliers = listSuppliers(user.shopId);
  const purchases = tab === "purchases" ? listPurchases(user.shopId) : [];
  const payable = totalPayable(user.shopId);
  const stockValue = allProducts.reduce((s, p) => s + Math.max(0, p.stock) * (owner ? p.cost_price : p.sell_price), 0);

  return (
    <>
      <PageHeader title={t("Products")} icon={<IconBox size={16} />}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download, not a page */}
        <a href="/api/export/products" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-2 hover:bg-hover">
          <IconDownload size={15} /> <span className="hidden sm:inline">{t("Export")}</span>
        </a>
        {tab === "suppliers" ? <NewSupplierButton /> : null}
        <NewPurchaseButton
          products={allProducts.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases, sell_price: p.sell_price, stock: p.stock, unit: p.unit, cost_price: owner ? p.cost_price : 0, pack_unit: p.pack_unit, pack_size: p.pack_size }))}
          suppliers={suppliers.map((s) => s.name)}
        />
        <NewProductButton key={String(sp.new ?? "")} showCost={owner} />
      </PageHeader>
      <Tabs
        active={tab}
        items={[
          { key: "products", label: t("Products"), href: "/products", count: allProducts.length },
          { key: "purchases", label: t("Stock purchases"), href: "/products?tab=purchases" },
          { key: "suppliers", label: t("Suppliers"), href: "/products?tab=suppliers", count: suppliers.length },
        ]}
      />
      {tab === "products" ? (
        <>
          <ListToolbar
            placeholder={t("Search products")}
            filters={[
              { key: "all", label: t("All"), count: allProducts.length },
              { key: "low", label: t("Low stock"), count: allProducts.filter((p) => p.is_low).length },
            ]}
          >
            <span className="hidden text-[12px] text-fg-3 md:inline">{t(owner ? "Stock value {amount} at cost" : "Stock value {amount}", { amount: formatMoney(stockValue) })}</span>
          </ListToolbar>
          {products.length === 0 ? (
            <EmptyState icon={<IconBox size={32} />} title={q || filter === "low" ? t("No products match") : t("No products yet")} description={t("Add what you sell with prices and stock. Tip: send a photo of a supplier bill to the AI to add many products at once.")} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Product")}</Th>
                  <Th align="right">{t("Price")}</Th>
                  {owner ? <Th align="right">{t("Cost")}</Th> : null}
                  <Th align="right">{t("In stock")}</Th>
                  <Th align="right">{t("Sold (30 days)")}</Th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-hover">
                    <Td>
                      <Link href={`/products/${p.id}`} className="flex items-center gap-2 font-medium hover:underline">
                        {p.name}
                        {p.is_low ? (
                          <Tag tone="orange">
                            <IconAlertTriangle size={11} /> {t("Low")}
                          </Tag>
                        ) : null}
                      </Link>
                    </Td>
                    <Td align="right">{formatMoney(p.sell_price)}</Td>
                    {owner ? <Td align="right" className="text-fg-3">{p.cost_price ? formatMoney(p.cost_price) : "—"}</Td> : null}
                    <Td align="right" className={p.stock <= 0 ? "text-danger" : p.is_low ? "text-warning" : ""}>
                      {formatQty(p.stock)} <span className="text-fg-3">{p.unit}</span>
                      {p.pack_unit && p.pack_size ? <div className="text-[11px] text-fg-3">{formatQty(Math.floor(p.stock / p.pack_size))} {p.pack_unit} + {formatQty(p.stock % p.pack_size)}</div> : null}
                    </Td>
                    <Td align="right" className="text-fg-2">{formatQty(p.sold_qty_30d)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      ) : null}
      {tab === "purchases" ? (
        purchases.length === 0 ? (
          <EmptyState icon={<IconBox size={32} />} title={t("No stock purchases yet")} description={t("Record stock you buy from suppliers. Stock and cost prices update automatically.")} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("No.")}</Th>
                <Th>{t("Date")}</Th>
                <Th>{t("Supplier")}</Th>
                <Th>{t("Items")}</Th>
                <Th align="right">{t("Total")}</Th>
                <Th align="right">{t("To pay")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-hover">
                  <Td className="font-medium">
                    <span className="flex items-center gap-1">{p.number}{p.source === "ai" ? <IconSparkles size={12} className="text-accent" /> : null}</span>
                  </Td>
                  <Td className="text-fg-2">{formatAD(p.date, true)}</Td>
                  <Td>{p.supplier_id ? <Link href={`/suppliers/${p.supplier_id}`} className="hover:underline">{p.supplier_name}</Link> : <span className="text-fg-3">—</span>}</Td>
                  <Td className="max-w-[280px] truncate text-fg-2">{p.items ?? p.note}</Td>
                  <Td align="right">{formatMoney(p.total)}</Td>
                  <Td align="right" className={p.due > 0 ? "text-danger" : "text-fg-3"}>{p.due > 0 ? formatMoney(p.due) : "—"}</Td>
                  <Td>{p.due > 0 ? <PurchasePayButton purchaseId={p.id} due={p.due} /> : null}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      ) : null}
      {tab === "suppliers" ? (
        suppliers.length === 0 ? (
          <EmptyState icon={<IconBox size={32} />} title={t("No suppliers yet")} description={t("Suppliers are added when you record a stock purchase, or add one with old dues.")} />
        ) : (
          <>
          {payable.total > 0 ? (
            <div className="flex items-center justify-between border-b border-line-2 px-4 py-2.5">
              <span className="text-fg-2">{t("You owe {count} suppliers", { count: payable.count })}</span>
              <span className="tabular text-[15px] font-semibold text-danger" data-testid="total-payable">{formatMoney(payable.total)}</span>
            </div>
          ) : null}
          <Table>
            <thead>
              <tr>
                <Th>{t("Supplier")}</Th>
                <Th>{t("Phone")}</Th>
                <Th align="right">{t("Purchases")}</Th>
                <Th align="right">{t("Total bought")}</Th>
                <Th align="right">{t("You owe")}</Th>
                <Th>{t("Last purchase")}</Th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-hover">
                  <Td className="font-medium">
                    <Link href={`/suppliers/${s.id}`} className="hover:underline">{s.name}</Link>
                  </Td>
                  <Td className="text-fg-2">{s.phone ?? "—"}</Td>
                  <Td align="right">{s.purchase_count}</Td>
                  <Td align="right">{formatMoney(s.total_purchases)}</Td>
                  <Td align="right" className={s.balance > 0 ? "text-danger" : "text-fg-3"}>{s.balance > 0 ? formatMoney(s.balance) : "—"}</Td>
                  <Td className="text-fg-2">{s.last_purchase ? formatAD(s.last_purchase, true) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          </>
        )
      ) : null}
    </>
  );
}
