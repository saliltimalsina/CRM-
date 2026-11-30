import { IconBell, IconConfetti } from "@tabler/icons-react";
import Link from "next/link";
import { ReminderLinks, BulkSmsButton } from "@/components/reminders";
import { PageHeader } from "@/components/shell";
import { Avatar, Card, EmptyState, Tag } from "@/components/ui";
import { reminderText } from "@/lib/bills";
import { formatAD, formatMoney, relativeTime } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { publicUrl } from "@/lib/origin";
import { customerShareToken } from "@/lib/services/customers";
import { upcomingFestival } from "@/lib/services/festivals";
import { duesList } from "@/lib/services/reports";
import { getShop } from "@/lib/services/shop";
import { smsConfig } from "@/lib/sms";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Reminders" };

export default async function RemindersPage() {
  const user = await requireUser();
  const t = makeT(user.language);
  const shop = getShop(user.shopId);
  const festival = upcomingFestival(user.shopId);
  const dues = await Promise.all(
    duesList(user.shopId).map(async (d) => ({ ...d, link: await publicUrl(`/k/${customerShareToken(user.shopId, d.id)}`) })),
  );
  const total = dues.reduce((sum, d) => sum + d.balance, 0);
  const sms = smsConfig();
  const smsTargets = dues.filter((d) => d.phone).map((d) => ({ id: d.id, link: d.link }));

  return (
    <>
      <PageHeader title={t("Send reminders")} breadcrumb={{ label: t("Customers"), href: "/customers" }} icon={<IconBell size={16} />}>
        {sms.enabled && user.role === "owner" ? <BulkSmsButton customers={smsTargets} /> : null}
      </PageHeader>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 md:p-6">
        {festival ? (
          <div className="flex items-start gap-3 rounded-lg border border-line-2 bg-warning-soft p-3 text-warning">
            <IconConfetti size={18} className="mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold">{t("{name} in {days} days", { name: festival.name, days: festival.daysLeft })}</div>
              <div className="text-[12px]">{t("A good time to collect udhaaro. The reminder mentions the festival.")}</div>
            </div>
          </div>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="text-fg-2">{t("{count} customers owe you", { count: dues.length })}</span>
          <span className="tabular text-[16px] font-semibold text-danger">{formatMoney(total)}</span>
        </div>
        <p className="text-[12px] text-fg-3">
          {t("Each message has the amount and a link to their khata with your QR. WhatsApp and SMS go from your own phone, free. Viber opens the share screen; pick the person there.")}
        </p>
        {dues.length === 0 ? (
          <EmptyState title={t("Nobody owes you money.")} description={t("Nothing to remind.")} />
        ) : (
          <Card>
            <ul>
              {dues.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0" data-testid="reminder-row">
                  <Avatar name={d.name} size={28} />
                  <Link href={`/customers/${d.id}`} className="min-w-0 flex-1 hover:underline">
                    <div className="truncate font-medium">{d.name}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-fg-3">
                      {d.phone ?? t("No phone")}
                      {d.overdue && d.promise_date ? <Tag tone="red">{t("Late · promised {date}", { date: formatAD(d.promise_date) })}</Tag> : null}
                      {d.last_reminded_at ? <span>· {t("Reminded {when}", { when: relativeTime(d.last_reminded_at) })}</span> : null}
                    </div>
                  </Link>
                  <span className="tabular font-semibold">{formatMoney(d.balance)}</span>
                  <ReminderLinks customerId={d.id} name={d.name} phone={d.phone} text={reminderText(shop.name, d.name, d.balance, d.link, festival?.name)} />
                </li>
              ))}
            </ul>
          </Card>
        )}
        {!sms.enabled && user.role === "owner" ? (
          <p className="text-[12px] text-fg-3">{t("To send SMS to everyone at once, add a Sparrow SMS account in the server settings (SPARROW_SMS_TOKEN). It costs money per message.")}</p>
        ) : null}
      </div>
    </>
  );
}
