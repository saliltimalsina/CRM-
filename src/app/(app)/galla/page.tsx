import { IconCash } from "@tabler/icons-react";
import Link from "next/link";
import { CashCloseForm } from "@/components/forms/khata-forms";
import { DaySummaryCard } from "@/components/day-summary";
import { PageHeader } from "@/components/shell";
import { Card, SectionTitle, Table, Td, Th } from "@/components/ui";
import { daySummaryText } from "@/lib/bills";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/constants";
import { addDays, formatAD, formatBS, formatDateBoth, formatMoney, formatQty, isISODate, todayISO } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { cashDay, listClosings } from "@/lib/services/cash";
import { lowStock, totalOutstanding } from "@/lib/services/reports";
import { getShop } from "@/lib/services/shop";
import { totalPayable } from "@/lib/services/suppliers";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Galla" };

function Line({ label, value, tone, testId }: { label: string; value: number; tone?: "plus" | "minus" | "total"; testId?: string }) {
  return (
    <div className={`flex items-center justify-between px-4 py-2 ${tone === "total" ? "border-t border-line-2 text-[15px] font-semibold" : ""}`}>
      <span className={tone === "total" ? "" : "text-fg-2"}>{label}</span>
      <span className={`tabular ${tone === "minus" ? "text-danger" : tone === "plus" ? "text-success" : ""}`} data-testid={testId}>
        {tone === "minus" ? "− " : tone === "plus" ? "+ " : ""}
        {formatMoney(value)}
      </span>
    </div>
  );
}

export default async function GallaPage(props: PageProps<"/galla">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const sp = await props.searchParams;
  const today = todayISO();
  const date = typeof sp.date === "string" && isISODate(sp.date) && sp.date <= today ? sp.date : today;
  const shop = getShop(user.shopId);
  const day = cashDay(user.shopId, date);
  const history = listClosings(user.shopId, 14);
  const low = lowStock(user.shopId);
  const summaryInput = {
    shopName: shop.name,
    dateBS: formatBS(date),
    salesTotal: day.salesTotal,
    salesCount: day.salesCount,
    cashIn: day.cashIn,
    digitalIn: day.digitalIn,
    bankIn: day.bankIn,
    udhaaroGiven: day.udhaaroGiven,
    expenses: day.expensesCash + day.expensesOther,
    expectedCash: day.expected,
    totalUdhaaro: totalOutstanding(user.shopId).total,
    payable: totalPayable(user.shopId).total,
    lowStock: low.map((p) => ({ name: p.name, stock: `${formatQty(p.stock)} ${p.unit}` })),
  };

  return (
    <>
      <PageHeader title={t("Galla (cash count)")} icon={<IconCash size={16} />}>
        <Link href={`/galla?date=${addDays(date, -1)}`} className="inline-flex h-8 items-center rounded-md px-2 text-fg-2 hover:bg-hover">
          ← {t("Previous day")}
        </Link>
        {date < today ? (
          <Link href={`/galla?date=${addDays(date, 1)}`} className="inline-flex h-8 items-center rounded-md px-2 text-fg-2 hover:bg-hover">
            {t("Next day")} →
          </Link>
        ) : null}
      </PageHeader>
      <div className="mx-auto grid max-w-5xl gap-5 p-4 @3xl:grid-cols-[1fr_340px] md:p-6">
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <h2 className="text-[18px] font-semibold">{date === today ? t("Today") : formatAD(date, true)}</h2>
            <p className="text-fg-3">{formatDateBoth(date)}</p>
          </div>
          <Card>
            <SectionTitle>
              <span className="px-4">{t("Cash in the galla")}</span>
            </SectionTitle>
            <Line label={t("Cash at the start")} value={day.opening} />
            <Line label={t("Cash received (sales and udhaaro)")} value={day.cashIn} tone="plus" />
            <Line label={t("Cash expenses")} value={day.expensesCash} tone="minus" />
            <Line label={t("Cash paid to suppliers")} value={day.suppliersCash} tone="minus" />
            <Line label={t("Should be in the galla")} value={day.expected} tone="total" testId="galla-expected" />
            {!day.openingKnown ? <p className="px-4 pb-3 text-[12px] text-warning">{t("First count: enter how much cash was in the galla this morning.")}</p> : null}
          </Card>
          <Card>
            <SectionTitle>
              <span className="px-4">{t("Not in the galla")}</span>
            </SectionTitle>
            <Line label={t("QR / eSewa / Khalti / Fonepay")} value={day.digitalIn} />
            <Line label={t("Bank and cheque")} value={day.bankIn} />
            <Line label={t("New udhaaro given")} value={day.udhaaroGiven} />
            <Line label={t("Expenses paid other ways")} value={day.expensesOther} />
            <Line label={t("Supplier payments other ways")} value={day.suppliersOther} />
            {day.byMethod.length ? (
              <p className="px-4 pb-3 text-[12px] text-fg-3">
                {day.byMethod.map((m) => `${PAYMENT_METHOD_LABELS[m.method as PaymentMethod] ?? m.method} ${formatMoney(m.amount)}`).join(" · ")}
              </p>
            ) : null}
          </Card>
          <div className="flex items-center justify-between rounded-lg border border-line-2 px-4 py-3">
            <span className="text-fg-2">{t("Sales")}</span>
            <span className="tabular font-semibold">
              {formatMoney(day.salesTotal)} <span className="font-normal text-fg-3">· {t("{count} bills", { count: day.salesCount })}</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <Card className="p-4">
            <SectionTitle>{day.closing ? t("Counted") : t("Count the cash")}</SectionTitle>
            {day.closing ? (
              <p className="mb-3 text-[12px] text-fg-3">
                {t("Closed by {name}. You can count again to correct it.", { name: day.closing.user_name ?? "—" })}
              </p>
            ) : null}
            <CashCloseForm key={`${date}-${day.closing?.id ?? 0}`} date={date} expected={day.expected} openingKnown={day.openingKnown} closed={day.closing} />
          </Card>
          <DaySummaryCard roman={daySummaryText(summaryInput)} devanagari={daySummaryText(summaryInput, "devanagari")} ownerPhone={shop.phone} />
          {history.length ? (
            <div>
              <SectionTitle>{t("Last counts")}</SectionTitle>
              <Card>
                <Table>
                  <thead>
                    <tr>
                      <Th>{t("Date")}</Th>
                      <Th align="right">{t("Counted")}</Th>
                      <Th align="right">{t("Difference")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((c) => {
                      const diff = c.counted - c.expected;
                      return (
                        <tr key={c.id}>
                          <Td>
                            <Link href={`/galla?date=${c.date}`} className="hover:underline">
                              {formatAD(c.date)}
                            </Link>
                          </Td>
                          <Td align="right">{formatMoney(c.counted)}</Td>
                          <Td align="right" className={diff === 0 ? "text-success" : diff < 0 ? "text-danger" : "text-accent"}>
                            {diff === 0 ? "✓" : `${diff > 0 ? "+" : "−"}${formatMoney(Math.abs(diff))}`}
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </Card>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
