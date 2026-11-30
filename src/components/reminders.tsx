"use client";

import { IconBrandWhatsapp, IconCopy, IconMessage, IconPhoneCall, IconRefresh } from "@tabler/icons-react";
import { useState, useTransition } from "react";
import { markRemindedAction, resetCustomerLinkAction, sendSmsRemindersAction } from "@/app/actions";
import { smsLink, viberLink, whatsappLink } from "@/lib/format";
import { useT } from "./i18n";
import { useToast } from "./toast";
import { useAction } from "./use-action";
import { Button, cx } from "./ui";

// Viber's purple; the app has no other use for it.
function IconViber({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 18.5 4 21l3-1.2c1.3.6 2.8 1 4.5 1 5 0 8.5-2.7 8.5-8.4S16.5 4 11.5 4 3 6.9 3 12.4c0 2.5.7 4.5 2 6.1Z" />
      <path d="M9 8.5c.4 1.8 1.6 4 3.5 5.3.7.5 1.5.3 1.9-.3l.4-.6-1.6-1-.7.6c-.8-.4-1.6-1.3-2-2.1l.6-.7-1-1.6-.6.4c-.4.2-.6.6-.5 1" />
    </svg>
  );
}

export function ReminderLinks({ customerId, name, phone, text, size = "icon" }: { customerId: number; name: string; phone: string | null; text: string; size?: "icon" | "button" }) {
  const t = useT();
  const [, start] = useTransition();
  // Logged when the link is opened; the app can't know whether the message was actually sent.
  const mark = (channel: string) => start(() => void markRemindedAction(customerId, channel));
  const links = [
    { channel: "WhatsApp", href: whatsappLink(phone, text), icon: <IconBrandWhatsapp size={17} />, tone: "text-success hover:bg-success-soft", show: true },
    { channel: "Viber", href: viberLink(text), icon: <IconViber />, tone: "text-[#7360f2] hover:bg-[#7360f2]/10", show: true },
    { channel: "SMS", href: smsLink(phone, text), icon: <IconMessage size={17} />, tone: "text-accent hover:bg-accent-soft", show: !!phone },
  ].filter((l) => l.show);
  return (
    <span className="inline-flex items-center gap-1">
      {links.map((l) => (
        <a
          key={l.channel}
          href={l.href}
          target={l.channel === "WhatsApp" ? "_blank" : undefined}
          rel="noreferrer"
          onClick={() => mark(l.channel)}
          aria-label={t("Remind {name} on {channel}", { name, channel: l.channel })}
          title={t("Remind on {channel}", { channel: l.channel })}
          className={cx(
            "inline-flex items-center justify-center gap-1.5 rounded-md",
            size === "icon" ? "size-9 md:size-7" : "h-8 border border-line-2 px-2.5 font-medium",
            l.tone,
          )}
        >
          {l.icon}
          {size === "button" ? l.channel : null}
        </a>
      ))}
      {phone && size === "button" ? (
        <a href={`tel:${phone}`} aria-label={t("Call {name}", { name })} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-2.5 text-fg-2 hover:bg-hover">
          <IconPhoneCall size={15} />
        </a>
      ) : null}
    </span>
  );
}

export function KhataLinkBox({ customerId, link }: { customerId: number; link: string }) {
  const t = useT();
  const toast = useToast();
  const { run, pending } = useAction();
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line-2 p-3">
      <div className="text-[12px] text-fg-3">{t("Customer's khata link (no login needed). They see what they owe and your payment QR.")}</div>
      <a href={link} target="_blank" rel="noreferrer" className="truncate text-[12px] text-accent hover:underline" data-testid="khata-link">
        {link}
      </a>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          onClick={() => {
            navigator.clipboard?.writeText(link).then(
              () => toast("success", t("Link copied")),
              () => toast("error", t("Could not copy. Press and hold the link to copy it.")),
            );
          }}
        >
          <IconCopy size={13} /> {t("Copy")}
        </Button>
        {asking ? (
          <>
            <Button size="sm" variant="danger" disabled={pending} onClick={() => run(() => resetCustomerLinkAction(customerId), { onSuccess: () => setAsking(false) })}>
              {t("Yes, make a new link")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t("No")}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setAsking(true)} title={t("Use this if the link went to the wrong person")}>
            <IconRefresh size={13} /> {t("New link")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function BulkSmsButton({ customers }: { customers: { id: number; link: string }[] }) {
  const t = useT();
  const { run, pending } = useAction();
  const [asking, setAsking] = useState(false);
  if (!customers.length) return null;
  if (!asking) {
    return (
      <Button onClick={() => setAsking(true)}>
        <IconMessage size={15} /> {t("Send SMS to all ({count})", { count: customers.length })}
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="text-[12px] text-fg-2">{t("Each SMS costs money from your SMS account. Send {count}?", { count: customers.length })}</span>
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          run(() => sendSmsRemindersAction(customers.map((c) => c.id), Object.fromEntries(customers.map((c) => [c.id, c.link]))), { onSuccess: () => setAsking(false) })
        }
      >
        {pending ? t("Sending…") : t("Send")}
      </Button>
      <Button variant="ghost" onClick={() => setAsking(false)}>
        {t("No")}
      </Button>
    </span>
  );
}
