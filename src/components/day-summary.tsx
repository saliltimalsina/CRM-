"use client";

import { IconBrandWhatsapp, IconCopy } from "@tabler/icons-react";
import { useState } from "react";
import { whatsappLink } from "@/lib/format";
import { useLang, useT } from "./i18n";
import { useToast } from "./toast";
import { Button, Card, SectionTitle } from "./ui";

// The owner sends this to themselves (or a partner) at night. No scheduler or paid messaging needed.
export function DaySummaryCard({ roman, devanagari, ownerPhone }: { roman: string; devanagari: string; ownerPhone: string | null }) {
  const t = useT();
  const toast = useToast();
  const [script, setScript] = useState<"roman" | "devanagari">(useLang() === "ne" ? "devanagari" : "roman");
  const text = script === "roman" ? roman : devanagari;
  return (
    <Card className="p-4">
      <SectionTitle
        action={
          <span className="flex gap-1 text-[12px]">
            <button type="button" onClick={() => setScript("roman")} className={script === "roman" ? "font-semibold text-fg" : "text-fg-3"}>
              Roman
            </button>
            ·
            <button type="button" onClick={() => setScript("devanagari")} className={script === "devanagari" ? "font-semibold text-fg" : "text-fg-3"}>
              नेपाली
            </button>
          </span>
        }
      >
        {t("Today's summary")}
      </SectionTitle>
      <pre className="rounded-md bg-hover p-3 font-sans text-[13px] whitespace-pre-wrap" data-testid="day-summary">
        {text}
      </pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={whatsappLink(ownerPhone, text)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 px-3 font-medium text-success hover:bg-success-soft"
        >
          <IconBrandWhatsapp size={15} /> {t("Send on WhatsApp")}
        </a>
        <Button
          onClick={() =>
            navigator.clipboard?.writeText(text).then(
              () => toast("success", t("Copied")),
              () => toast("error", t("Could not copy")),
            )
          }
        >
          <IconCopy size={14} /> {t("Copy")}
        </Button>
      </div>
    </Card>
  );
}
