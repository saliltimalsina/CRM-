import { IconChartBar, IconDownload } from "@tabler/icons-react";
import Link from "next/link";
import { SalesChart } from "@/components/dashboard/sales-chart";
import { PageHeader } from "@/components/shell";
import { Card, SectionTitle, Stat, Table, Tabs, Td, Th } from "@/components/ui";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/constants";
import { formatMoney, formatQty } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { asPeriod, dailySeries, expensesByCategory, paymentsByMethod, periodLabel, PERIODS, summary, topCustomers, topProducts, totalOutstanding } from "@/lib/services/reports";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Reports" };

export default async function ReportsPage(props: PageProps<"/reports">) {
  const user = await requireUser();
  const sp = await props.searchParams;
  const period = asPeriod(sp.period ?? "month");
  const owner = user.role === "owner";
  const t = makeT(user.language);
  const s = summary(user.shopId, period);
  const products = topProducts(user.shopId, period, 10);
  const customers = topCustomers(user.shopId, period, 10);
  const methods = paymentsByMethod(user.shopId, period);
  const expenses = expensesByCategory(user.shopId, period);
  const outstanding = totalOutstanding(user.shopId);
  const days = period === "today" || period === "yesterday" || period === "week" ? 7 : 30;
  const series = dailySeries(user.shopId, days);
  const exportRange = period === "all" ? "" : `?from=${s.from}&to=${s.to}`;

  return (
    <>
      <PageHeader title={t("Reports")} icon={<IconChartBar size={16} />}>
        <a href={`/api/export/sales${exportRange}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
          <IconDownload size={15} /> {t("Sales (Excel)")}
        </a>
        <a href={`/api/export/expenses${exportRange}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
          <IconDownload size={15} /> {t("Expenses")}
        </a>
      </PageHeader>
      <Tabs
        active={period}
        items={PERIODS.map((p) => ({ key: p, label: t(periodLabel(p)), href: `/reports?period=${p}` }))}
      />
      <div className="mx-auto flex max-w-6xl flex-col gap-5 p-4 md:p-6">
        <Card className="grid grid-cols-2 @3xl:grid-cols-4 @3xl:divide-x @3xl:divide-line-2 [&>*:nth-child(n+5)]:border-t [&>*:nth-child(n+5)]:border-line-2">
          <Stat label={t("Sales")} value={formatMoney(s.salesTotal)} hint={t("{count} bills · {amount} discounts", { count: s.saleCount, amount: formatMoney(s.discounts) })} />
          <Stat label={t("Money received")} value={formatMoney(s.received)} hint={t("Cash + digital, incl. old udhaaro")} />
          <Stat label={t("Returns")} value={formatMoney(s.returns)} />
          <Stat label={t("Expenses")} value={formatMoney(s.expenses)} />
          {owner ? <Stat label={t("Gross profit")} value={formatMoney(s.grossProfit)} hint={t("Sales − cost of goods")} /> : null}
          {owner ? <Stat label={t("Net profit")} value={formatMoney(s.profit)} hint={t("After expenses")} tone={s.profit < 0 ? "danger" : "success"} /> : null}
          <Stat label={t("New udhaaro given")} value={formatMoney(s.newCredit)} />
          <Stat label={t("Total udhaaro now")} value={formatMoney(outstanding.total)} hint={t("{count} customers", { count: outstanding.count })} tone={outstanding.total ? "danger" : undefined} />
        </Card>

        <Card className="p-4">
          <div className="mb-3 font-medium">{t("Daily sales, last {days} days", { days })}</div>
          <SalesChart data={series} />
        </Card>

        <div className="grid gap-5 @5xl:grid-cols-2">
          <div>
            <SectionTitle>{t("Best-selling products")}</SectionTitle>
            <Card>
              {products.length === 0 ? (
                <div className="p-4 text-fg-3">{t("No sales in this period.")}</div>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>{t("Product")}</Th>
                      <Th align="right">{t("Qty")}</Th>
                      <Th align="right">{t("Sales")}</Th>
                      {owner ? <Th align="right">{t("Profit")}</Th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((p, i) => (
                      <tr key={i}>
                        <Td>{p.product_id ? <Link href={`/products/${p.product_id}`} className="hover:underline">{p.name}</Link> : p.name}</Td>
                        <Td align="right">{formatQty(p.qty)}</Td>
                        <Td align="right">{formatMoney(p.amount)}</Td>
                        {owner ? <Td align="right" className="text-fg-2">{formatMoney(Math.round(p.profit))}</Td> : null}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          <div>
            <SectionTitle>{t("Top customers")}</SectionTitle>
            <Card>
              {customers.length === 0 ? (
                <div className="p-4 text-fg-3">{t("No customer sales in this period.")}</div>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>{t("Customer")}</Th>
                      <Th align="right">{t("Bills")}</Th>
                      <Th align="right">{t("Bought")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <Td><Link href={`/customers/${c.id}`} className="hover:underline">{c.name}</Link></Td>
                        <Td align="right">{c.count}</Td>
                        <Td align="right">{formatMoney(c.amount)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          <div>
            <SectionTitle>{t("Money received by method")}</SectionTitle>
            <Card>
              {methods.length === 0 ? (
                <div className="p-4 text-fg-3">{t("No payments in this period.")}</div>
              ) : (
                <Table>
                  <tbody>
                    {methods.map((m) => (
                      <tr key={m.method}>
                        <Td>{PAYMENT_METHOD_LABELS[m.method as PaymentMethod] ?? m.method}</Td>
                        <Td align="right">{formatMoney(m.amount)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          <div>
            <SectionTitle>{t("Expenses by category")}</SectionTitle>
            <Card>
              {expenses.length === 0 ? (
                <div className="p-4 text-fg-3">{t("No expenses in this period.")}</div>
              ) : (
                <Table>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.category}>
                        <Td>{t(e.category)}</Td>
                        <Td align="right">{formatMoney(e.amount)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
