import { IconSettings } from "@tabler/icons-react";
import { AddStaffButton, ChangePasswordButton, ResetPasswordButton } from "@/components/buttons";
import { DeleteFestivalButton, FestivalForm } from "@/components/forms/khata-forms";
import { DangerAction } from "@/components/forms/simple-forms";
import { PageHeader } from "@/components/shell";
import { Avatar, Card, SectionTitle, Tag } from "@/components/ui";
import { aiConfig } from "@/lib/ai/providers";
import { formatAD, formatBS } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { listFestivals } from "@/lib/services/festivals";
import { smsConfig } from "@/lib/sms";
import { getShop, listUsers } from "@/lib/services/shop";
import { requireUser } from "@/lib/session";
import { ShopForm } from "./shop-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const shop = getShop(user.shopId);
  const users = listUsers(user.shopId);
  const ai = aiConfig();
  const owner = user.role === "owner";
  const t = makeT(user.language);
  const festivals = listFestivals(user.shopId);
  const sms = smsConfig();
  return (
    <>
      <PageHeader title={t("Settings")} icon={<IconSettings size={16} />} />
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
        {owner ? (
          <section>
            <SectionTitle>{t("Shop")}</SectionTitle>
            <Card className="p-4">
              <ShopForm shop={shop} />
            </Card>
          </section>
        ) : null}

        <section>
          <SectionTitle action={owner ? <AddStaffButton /> : null}>{t("People")}</SectionTitle>
          <Card>
            <ul>
              {users.map((u) => (
                <li key={u.id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                  <Avatar name={u.name} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      {u.name} {u.id === user.userId ? <span className="text-fg-3">({t("you")})</span> : null}
                    </div>
                    <div className="text-[12px] text-fg-3">{u.phone}</div>
                  </div>
                  <Tag tone={u.role === "owner" ? "purple" : "gray"}>{t(u.role === "owner" ? "Owner" : "Staff")}</Tag>
                  {!u.active ? <Tag tone="red">{t("No access")}</Tag> : null}
                  {owner && u.id !== user.userId ? <ResetPasswordButton userId={u.id} name={u.name} /> : null}
                  {owner && u.id !== user.userId ? <DangerAction kind="toggleUser" id={u.id} active={!!u.active} label={t(u.active ? "Turn off" : "Turn on")} question={t(u.active ? "Turn off access?" : "Turn on access?")} size="sm" /> : null}
                </li>
              ))}
            </ul>
          </Card>
          <div className="mt-2">
            <ChangePasswordButton />
          </div>
        </section>

        <section>
          <SectionTitle>{t("Festival reminders")}</SectionTitle>
          <Card className="flex flex-col gap-3 p-4">
            <p className="text-[12px] text-fg-3">
              {t("Three weeks before each date, the dashboard suggests sending udhaaro reminders. Dashain and Tihar move every year; add next year's dates when the calendar is out.")}
            </p>
            <ul className="flex flex-col" data-testid="festival-list">
              {festivals.map((f) => (
                <li key={`${f.name}-${f.date}`} className="flex items-center justify-between gap-2 border-b border-line py-1.5 last:border-b-0">
                  <span>{f.name}</span>
                  <span className="flex items-center gap-2 text-fg-2">
                    {formatAD(f.date, true)} · {formatBS(f.date)}
                    {owner && f.id ? <DeleteFestivalButton id={f.id} /> : null}
                  </span>
                </li>
              ))}
            </ul>
            {owner ? <FestivalForm /> : null}
          </Card>
        </section>

        <section>
          <SectionTitle>{t("SMS")}</SectionTitle>
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span>{t("Send many SMS at once (Sparrow SMS)")}</span>
              {sms.enabled ? <Tag tone="green">{t("Connected")}</Tag> : <Tag tone="gray">{t("Not set")}</Tag>}
            </div>
            <p className="text-[12px] text-fg-3">
              {t("Optional and paid per message. Without it, reminders still go by SMS from your own phone, WhatsApp or Viber, for free.")}
            </p>
          </Card>
        </section>

        <section>
          <SectionTitle>AI</SectionTitle>
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span>Groq (fast; reads text, photos and voice)</span>
              {ai.groqKey ? <Tag tone="green">Connected</Tag> : <Tag tone="red">Not set</Tag>}
            </div>
            <div className="flex items-center justify-between">
              <span>OpenRouter (free backup models)</span>
              {ai.openrouterKey ? <Tag tone="green">Connected</Tag> : <Tag tone="gray">Not set</Tag>}
            </div>
            <p className="text-[12px] text-fg-3">
              Keys live in <code>.env.local</code> on the server. OpenRouter is limited to free models unless <code>AI_ALLOW_PAID_MODELS=1</code> is set. AI only prepares drafts; nothing is saved until someone presses Save.
            </p>
          </Card>
        </section>
      </div>
    </>
  );
}
