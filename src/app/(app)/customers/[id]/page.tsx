import { IconBell, IconMapPin, IconNote, IconPhone, IconPlus, IconUsers, IconCalendar, IconSparkles } from "@tabler/icons-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityList } from "@/components/activity-list";
import { EditCustomerButton, ReceivePaymentButton } from "@/components/buttons";
import { AddRecurringButton, BillRecurringButton, OpeningBalanceButton, StopRecurringButton } from "@/components/forms/khata-forms";
import { DangerAction } from "@/components/forms/simple-forms";
import { KhataLinkBox, ReminderLinks } from "@/components/reminders";
import { PageHeader } from "@/components/shell";
import { Avatar, ButtonLink, Card, SectionTitle, Table, Tabs, Tag, Td, Th } from "@/components/ui";
import { reminderText } from "@/lib/bills";
import { formatAD, formatBS, formatMoney, formatQty, relativeTime, todayISO } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { publicUrl } from "@/lib/origin";
import { customerLedger, customerShareToken, getCustomer } from "@/lib/services/customers";
import { upcomingFestival } from "@/lib/services/festivals";
import { listProducts } from "@/lib/services/products";
import { listRecurring, pendingFor } from "@/lib/services/recurring";
import { activityFeed } from "@/lib/services/reports";
import { listSales } from "@/lib/services/sales";
import { getShop } from "@/lib/services/shop";
import { requireUser } from "@/lib/session";

import { SALE_STATUS_LABEL as STATUS_LABEL, SALE_STATUS_TONE as STATUS_TONE } from "@/components/status";

export default async function CustomerPage(props: PageProps<"/customers/[id]">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const { id } = await props.params;
  const sp = await props.searchParams;
  const customer = getCustomer(user.shopId, Number(id));
  if (!customer || customer.archived) notFound();
  const shop = getShop(user.shopId);
  const tab = sp.tab === "bills" || sp.tab === "activity" ? sp.tab : "khata";
  const ledger = customerLedger(user.shopId, customer.id);
  const sales = listSales(user.shopId, { customerId: customer.id });
  const activity = activityFeed(user.shopId, { customerId: customer.id, limit: 100 });
  const late = customer.balance > 0 && customer.promise_date && customer.promise_date < todayISO();
  const status = t(customer.balance > 0 ? (customer.total_paid > 0 ? "Partly paid" : "Unpaid") : customer.balance < 0 ? "Advance" : "Settled");
  const firstDate = ledger[0]?.date ?? customer.created_at.slice(0, 10);
  const khataLink = await publicUrl(`/k/${customerShareToken(user.shopId, customer.id)}`);
  const festival = upcomingFestival(user.shopId);
  const regular = listRecurring(user.shopId, { customerId: customer.id }).map((r) => ({ item: r, due: pendingFor(r) }));
  const products = listProducts(user.shopId).map((p) => ({ id: p.id, name: p.name, sell_price: p.sell_price, unit: p.unit }));

  return (
    <>
      <PageHeader title={customer.name} breadcrumb={{ label: t("Customers"), href: "/customers" }} icon={<IconUsers size={16} />}>
        {customer.balance > 0 ? (
          <ReminderLinks customerId={customer.id} name={customer.name} phone={customer.phone} text={reminderText(shop.name, customer.name, customer.balance, khataLink, festival?.name)} size="button" />
        ) : null}
        <ButtonLink href={`/sales/new?customer=${customer.id}`}>
          <IconPlus size={15} /> {t("New sale")}
        </ButtonLink>
        <ReceivePaymentButton customerId={customer.id} balance={customer.balance} name={customer.name} />
      </PageHeader>

      <div className="grid @5xl:grid-cols-[300px_1fr]">
        <aside className="flex flex-col gap-4 border-b border-line-2 p-4 @5xl:min-h-[calc(100dvh-64px)] @5xl:border-r @5xl:border-b-0">
          <div className="flex items-center gap-3">
            <Avatar name={customer.name} size={40} />
            <div className="min-w-0">
              <div className="truncate text-[16px] font-semibold">{customer.name}</div>
              <div className="text-[12px] text-fg-3">{t("Customer since {date}", { date: formatAD(firstDate, true) })}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Tag tone={customer.balance > 0 ? (late ? "red" : "orange") : customer.balance < 0 ? "blue" : "green"}>{late ? t("Late payment") : status}</Tag>
            {customer.last_reminded_at ? (
              <Tag>
                <IconBell size={11} /> {t("Reminded {when}", { when: relativeTime(customer.last_reminded_at) })}
              </Tag>
            ) : null}
          </div>
          <dl className="flex flex-col gap-2.5 text-[13px]">
            <div className="flex items-center gap-2">
              <IconPhone size={15} className="text-fg-3" />
              {customer.phone ? <a href={`tel:${customer.phone}`} className="hover:underline">{customer.phone}</a> : <span className="text-fg-4">{t("No phone")}</span>}
            </div>
            <div className="flex items-center gap-2">
              <IconMapPin size={15} className="text-fg-3" />
              {customer.address ?? <span className="text-fg-4">{t("No address")}</span>}
            </div>
            <div className="flex items-center gap-2">
              <IconCalendar size={15} className="text-fg-3" />
              {customer.promise_date ? <span className={late ? "text-danger" : ""}>{t("Promised to pay by {date}", { date: `${formatAD(customer.promise_date, true)} (${formatBS(customer.promise_date)})` })}</span> : <span className="text-fg-4">{t("No payment promise")}</span>}
            </div>
            <div className="flex items-start gap-2">
              <IconNote size={15} className="mt-0.5 shrink-0 text-fg-3" />
              {customer.notes ? <span className="whitespace-pre-wrap">{customer.notes}</span> : <span className="text-fg-4">{t("No notes")}</span>}
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <EditCustomerButton customer={customer} />
            <OpeningBalanceButton customerId={customer.id} />
            {user.role === "owner" ? <DangerAction kind="archiveCustomer" id={customer.id} label={t("Remove")} question={t("Remove customer?")} /> : null}
          </div>
          <KhataLinkBox customerId={customer.id} link={khataLink} />
          <div>
            <SectionTitle action={<AddRecurringButton customerId={customer.id} products={products} />}>{t("Takes regularly")}</SectionTitle>
            {regular.length === 0 ? (
              <p className="text-[12px] text-fg-3">{t("Milk every day, newspaper every month… add it once and bill it in one tap.")}</p>
            ) : (
              <ul className="flex flex-col gap-2" data-testid="regular-items">
                {regular.map(({ item, due }) => (
                  <li key={item.id} className="rounded-md border border-line-2 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {item.name} × {formatQty(item.qty)}
                      </span>
                      <span className="text-[12px] text-fg-3">{t(item.frequency === "daily" ? "every day" : "every month")} · {formatMoney(item.unit_price)}</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[12px] text-fg-2">{due && due.amount > 0 ? `${due.label}: ${formatMoney(due.amount)}` : t("All billed")}</span>
                      <span className="flex gap-1">
                        {due && due.amount > 0 ? <BillRecurringButton id={item.id} label={t("Make bill")} /> : null}
                        <StopRecurringButton id={item.id} />
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <section className="min-w-0">
          <div className="grid grid-cols-3 border-b border-line-2">
            <div className="px-4 py-3">
              <div className="text-[12px] text-fg-3">{t("Total purchases")}</div>
              <div className="tabular text-[20px] font-semibold">{formatMoney(customer.total_sales)}</div>
            </div>
            <div className="border-l border-line-2 px-4 py-3">
              <div className="text-[12px] text-fg-3">{t("Paid")}</div>
              <div className="tabular text-[20px] font-semibold text-success">{formatMoney(customer.total_paid + customer.total_returns)}</div>
              {customer.total_returns ? <div className="text-[11px] text-fg-3">{t("incl. {amount} returns", { amount: formatMoney(customer.total_returns) })}</div> : null}
            </div>
            <div className="border-l border-line-2 px-4 py-3">
              <div className="text-[12px] text-fg-3">{customer.balance < 0 ? t("Advance") : t("Remaining")}</div>
              <div className={`tabular text-[20px] font-semibold ${customer.balance > 0 ? "text-danger" : ""}`} data-testid="customer-balance">
                {formatMoney(Math.abs(customer.balance))}
              </div>
            </div>
          </div>
          <Tabs
            active={tab}
            items={[
              { key: "khata", label: t("Khata"), href: `/customers/${customer.id}`, count: ledger.length },
              { key: "bills", label: t("Bills"), href: `/customers/${customer.id}?tab=bills`, count: sales.length },
              { key: "activity", label: t("Activity"), href: `/customers/${customer.id}?tab=activity` },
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
                    <Th align="right">{t("Balance")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {[...ledger].reverse().map((entry) => (
                    <tr key={`${entry.kind}-${entry.id}`} className="hover:bg-hover">
                      <Td className="text-fg-2">
                        {formatAD(entry.date)}
                        <div className="text-[11px] text-fg-3">{formatBS(entry.date)}</div>
                      </Td>
                      <Td className="max-w-[360px] truncate whitespace-normal">
                        {entry.sale_id ? (
                          <Link href={`/sales/${entry.sale_id}`} className="hover:underline">
                            {entry.description}
                          </Link>
                        ) : (
                          entry.description
                        )}
                      </Td>
                      <Td align="right">{entry.debit ? formatMoney(entry.debit) : ""}</Td>
                      <Td align="right" className="text-success">{entry.credit ? formatMoney(entry.credit) : ""}</Td>
                      <Td align="right" className={entry.balance > 0 ? "font-medium" : "text-fg-3"}>
                        {entry.balance < 0 ? `${t("Adv")} ${formatMoney(-entry.balance)}` : formatMoney(entry.balance)}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )
          ) : null}
          {tab === "bills" ? (
            sales.length === 0 ? (
              <div className="p-8 text-center text-fg-3">{t("No bills yet.")}</div>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{t("Bill")}</Th>
                    <Th>{t("Date")}</Th>
                    <Th>{t("Items")}</Th>
                    <Th align="right">{t("Amount")}</Th>
                    <Th align="right">{t("Remaining")}</Th>
                    <Th>{t("Status")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s) => (
                    <tr key={s.id} className="hover:bg-hover">
                      <Td>
                        <Link href={`/sales/${s.id}`} className="flex items-center gap-1 font-medium hover:underline">
                          {s.number}
                          {s.source === "ai" ? <IconSparkles size={12} className="text-accent" /> : null}
                        </Link>
                      </Td>
                      <Td className="text-fg-2">{formatAD(s.date)}</Td>
                      <Td className="max-w-[260px] truncate text-fg-2">{s.item_summary}</Td>
                      <Td align="right">{formatMoney(s.total)}</Td>
                      <Td align="right" className={s.due > 0 ? "text-danger" : "text-fg-3"}>{s.due > 0 ? formatMoney(s.due) : "—"}</Td>
                      <Td>
                        <Tag tone={STATUS_TONE[s.status]}>{t(STATUS_LABEL[s.status])}</Tag>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )
          ) : null}
          {tab === "activity" ? (
            <Card className="m-4 p-3">
              <ActivityList rows={activity} />
            </Card>
          ) : null}
        </section>
      </div>
    </>
  );
}
