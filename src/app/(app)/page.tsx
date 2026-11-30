import { IconAlertTriangle, IconBell, IconCash, IconConfetti, IconLayoutDashboard, IconPlus, IconRepeat, IconTruck } from "@tabler/icons-react";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { AiHero } from "@/components/dashboard/ai-hero";
import { SalesChart } from "@/components/dashboard/sales-chart";
import { BillRecurringButton } from "@/components/forms/khata-forms";
import { ReminderLinks } from "@/components/reminders";
import { PageHeader } from "@/components/shell";
import { Avatar, ButtonLink, Card, SectionTitle, Stat, Tag } from "@/components/ui";
import { reminderText } from "@/lib/bills";
import { formatBS, formatDateBoth, formatMoney, formatQty, todayISO } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { publicUrl } from "@/lib/origin";
import { cashDay } from "@/lib/services/cash";
import { customerShareToken } from "@/lib/services/customers";
import { upcomingFestival } from "@/lib/services/festivals";
import { dueRecurring } from "@/lib/services/recurring";
import { activityFeed, dailySeries, duesList, lowStock, summary, totalOutstanding } from "@/lib/services/reports";
import { getShop } from "@/lib/services/shop";
import { totalPayable } from "@/lib/services/suppliers";
import { requireUser } from "@/lib/session";

export default async function DashboardPage() {
  const user = await requireUser();
  const t = makeT(user.language);
  const shop = getShop(user.shopId);
  const today = summary(user.shopId, "today");
  const outstanding = totalOutstanding(user.shopId);
  const payable = totalPayable(user.shopId);
  const galla = cashDay(user.shopId);
  const festival = upcomingFestival(user.shopId);
  const regular = dueRecurring(user.shopId);
  const series = dailySeries(user.shopId, 14);
  const dues = await Promise.all(
    duesList(user.shopId)
      .slice(0, 6)
      .map(async (d) => ({ ...d, link: await publicUrl(`/k/${customerShareToken(user.shopId, d.id)}`) })),
  );
  const low = lowStock(user.shopId).slice(0, 6);
  const activity = activityFeed(user.shopId, { limit: 12 });
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kathmandu" }).format(new Date()));
  const greeting = t(hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

  return (
    <>
      <PageHeader title={t("Dashboard")} icon={<IconLayoutDashboard size={16} />}>
        <ButtonLink href="/sales/new" variant="primary">
          <IconPlus size={15} /> {t("New sale")}
        </ButtonLink>
      </PageHeader>
      <div className="mx-auto flex max-w-6xl flex-col gap-5 p-4 md:p-6">
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="text-[20px] font-semibold">
              {greeting}, {user.name.split(" ")[0]}
            </h2>
            <p className="text-fg-3">
              {formatDateBoth(todayISO())} · {formatBS(todayISO(), "np")}
            </p>
          </div>
          <AiHero />
        </div>

        {festival && outstanding.count > 0 ? (
          <Link href="/customers/reminders" className="flex items-center gap-3 rounded-lg border border-line-2 bg-warning-soft p-3 text-warning hover:opacity-90" data-testid="festival-banner">
            <IconConfetti size={18} className="shrink-0" />
            <span className="flex-1">
              <span className="font-semibold">{t("{name} in {days} days", { name: festival.name, days: festival.daysLeft })}.</span>{" "}
              {t("{count} customers owe {amount}. Send reminders →", { count: outstanding.count, amount: formatMoney(outstanding.total) })}
            </span>
          </Link>
        ) : null}

        <Card className="grid grid-cols-2 divide-line-2 @3xl:grid-cols-4 @3xl:divide-x [&>*:nth-child(n+3)]:border-t [&>*:nth-child(n+3)]:border-line-2 @3xl:[&>*:nth-child(n+3)]:border-t-0">
          <Stat label={t("Today's sales")} value={formatMoney(today.salesTotal)} hint={t(today.saleCount === 1 ? "{count} bill" : "{count} bills", { count: today.saleCount })} />
          <Stat label={t("Money received today")} value={formatMoney(today.received)} hint={today.newCredit ? t("{amount} new udhaaro", { amount: formatMoney(today.newCredit) }) : t("No new udhaaro")} />
          <Stat label={t("Total udhaaro (to collect)")} value={formatMoney(outstanding.total)} hint={t(outstanding.count === 1 ? "{count} customer" : "{count} customers", { count: outstanding.count })} tone={outstanding.total > 0 ? "danger" : undefined} />
          <Stat label={t("Expenses today")} value={formatMoney(today.expenses)} hint={user.role === "owner" ? t("Profit today {amount}", { amount: formatMoney(today.profit) }) : undefined} />
        </Card>

        <div className="grid gap-3 @3xl:grid-cols-3">
          <Link href="/galla" className="flex items-center gap-3 rounded-lg border border-line-2 bg-bg p-3 hover:bg-hover" data-testid="galla-card">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-success-soft text-success">
              <IconCash size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{galla.closing ? t("Galla counted ✓") : t("Count today's galla")}</span>
              <span className="block text-[12px] text-fg-3">{t("Cash that should be there: {amount}", { amount: formatMoney(galla.expected) })}</span>
            </span>
          </Link>
          <Link href="/products?tab=suppliers" className="flex items-center gap-3 rounded-lg border border-line-2 bg-bg p-3 hover:bg-hover">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-warning-soft text-warning">
              <IconTruck size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{t("You owe suppliers")}</span>
              <span className="block text-[12px] text-fg-3">{payable.total > 0 ? t("{amount} to {count} suppliers", { amount: formatMoney(payable.total), count: payable.count }) : t("Nothing to pay")}</span>
            </span>
          </Link>
          <Link href="/customers/reminders" className="flex items-center gap-3 rounded-lg border border-line-2 bg-bg p-3 hover:bg-hover">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
              <IconBell size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{t("Send reminders")}</span>
              <span className="block text-[12px] text-fg-3">{t("WhatsApp, Viber or SMS")}</span>
            </span>
          </Link>
        </div>

        <div className="grid gap-5 @5xl:grid-cols-[1fr_340px]">
          <div className="flex min-w-0 flex-col gap-5">
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="font-medium">{t("Sales, last 14 days")}</div>
                  <div className="text-[12px] text-fg-3">{t("{amount} total", { amount: formatMoney(series.reduce((s, d) => s + d.sales, 0)) })}</div>
                </div>
                <Link href="/reports" className="text-[12px] text-fg-3 hover:text-fg-2">
                  {t("Reports")} →
                </Link>
              </div>
              <SalesChart data={series} />
            </Card>

            <div>
              <SectionTitle
                action={
                  <Link href="/customers?filter=owing" className="text-[12px] text-fg-3 hover:text-fg-2">
                    {t("See all")}
                  </Link>
                }
              >
                {t("Udhaaro to collect")}
              </SectionTitle>
              <Card>
                {dues.length === 0 ? (
                  <div className="px-4 py-6 text-center text-fg-3">{t("Nobody owes you money.")} 🎉</div>
                ) : (
                  <ul>
                    {dues.map((d) => (
                      <li key={d.id} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0">
                        <Avatar name={d.name} size={24} />
                        <Link href={`/customers/${d.id}`} className="min-w-0 flex-1 hover:underline">
                          <div className="truncate font-medium">{d.name}</div>
                          <div className="text-[12px] text-fg-3">
                            {d.promise_date ? d.overdue ? <Tag tone="red">{t("Late · promised {date}", { date: d.promise_date })}</Tag> : t("Promised by {date}", { date: d.promise_date }) : (d.phone ?? t("No phone"))}
                          </div>
                        </Link>
                        <span className="tabular font-semibold">{formatMoney(d.balance)}</span>
                        <ReminderLinks customerId={d.id} name={d.name} phone={d.phone} text={reminderText(shop.name, d.name, d.balance, d.link, festival?.name)} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            {regular.length ? (
              <div>
                <SectionTitle>{t("Regular bills to make")}</SectionTitle>
                <Card>
                  <ul>
                    {regular.slice(0, 8).map((r) => (
                      <li key={r.id} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0">
                        <IconRepeat size={15} className="shrink-0 text-fg-3" />
                        <Link href={`/customers/${r.customer_id}`} className="min-w-0 flex-1 hover:underline">
                          <div className="truncate font-medium">
                            {r.customer_name} · {r.name}
                          </div>
                          <div className="text-[12px] text-fg-3">{r.label}</div>
                        </Link>
                        <span className="tabular">{formatMoney(r.amount)}</span>
                        <BillRecurringButton id={r.id} label={t("Make bill")} />
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            ) : null}

            {low.length ? (
              <div>
                <SectionTitle
                  action={
                    <Link href="/products?filter=low" className="text-[12px] text-fg-3 hover:text-fg-2">
                      {t("See all")}
                    </Link>
                  }
                >
                  {t("Running low")}
                </SectionTitle>
                <Card>
                  <ul>
                    {low.map((p) => (
                      <li key={p.id} className="flex items-center gap-2 border-b border-line px-3 py-2 last:border-b-0">
                        <IconAlertTriangle size={15} className="text-warning" />
                        <Link href={`/products/${p.id}`} className="flex-1 truncate hover:underline">
                          {p.name}
                        </Link>
                        <span className="tabular text-fg-2">{t("{qty} left", { qty: `${formatQty(p.stock)} ${p.unit}` })}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            ) : null}
          </div>

          <div className="min-w-0">
            <SectionTitle
              action={
                <Link href="/activity" className="text-[12px] text-fg-3 hover:text-fg-2">
                  {t("All activity")}
                </Link>
              }
            >
              {t("Recent activity")}
            </SectionTitle>
            <Card className="p-3">
              <ActivityList rows={activity} empty={t("Record your first sale to see it here.")} />
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
