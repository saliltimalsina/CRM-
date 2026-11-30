import { IconBell, IconBrandWhatsapp, IconDownload, IconUsers } from "@tabler/icons-react";
import Link from "next/link";
import { NewCustomerButton } from "@/components/buttons";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/shell";
import { Avatar, ButtonLink, EmptyState, Table, Tag, Td, Th } from "@/components/ui";
import { reminderText } from "@/lib/bills";
import { formatAD, formatMoney, todayISO, whatsappLink } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { listCustomers } from "@/lib/services/customers";
import { getShop } from "@/lib/services/shop";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Customers" };

export default async function CustomersPage(props: PageProps<"/customers">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const sp = await props.searchParams;
  const filter = sp.filter === "owing" || sp.filter === "overdue" ? sp.filter : "all";
  const q = typeof sp.q === "string" ? sp.q : "";
  const shop = getShop(user.shopId);
  const all = listCustomers(user.shopId);
  const rows = listCustomers(user.shopId, { search: q, filter, sort: filter === "all" ? "name" : "balance" });
  const today = todayISO();
  const owingCount = all.filter((c) => c.balance > 0).length;
  const overdueCount = all.filter((c) => c.balance > 0 && c.promise_date && c.promise_date < today).length;
  const totalOwed = rows.reduce((s, c) => s + Math.max(0, c.balance), 0);

  return (
    <>
      <PageHeader title={t("Customers")} icon={<IconUsers size={16} />}>
        {owingCount > 0 ? (
          <ButtonLink href="/customers/reminders">
            <IconBell size={15} /> <span className="hidden sm:inline">{t("Send reminders")}</span>
          </ButtonLink>
        ) : null}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download, not a page */}
        <a href="/api/export/customers" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-2 hover:bg-hover" title={t("Download as Excel/CSV")}>
          <IconDownload size={15} /> <span className="hidden sm:inline">{t("Export")}</span>
        </a>
        <NewCustomerButton key={String(sp.new ?? "")} />
      </PageHeader>
      <ListToolbar
        placeholder={t("Name or phone")}
        filters={[
          { key: "all", label: t("All"), count: all.length },
          { key: "owing", label: t("Udhaaro"), count: owingCount },
          { key: "overdue", label: t("Late"), count: overdueCount },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={<IconUsers size={32} />}
          title={q || filter !== "all" ? t("No customers match") : t("No customers yet")}
          description={
            q || filter !== "all"
              ? t("Try a different search or filter.")
              : t("Add your regular customers to keep their khata. Have an old paper khata? Send a photo of it to the AI and it adds everyone's old udhaaro.")
          }
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("Name")}</Th>
              <Th>{t("Phone")}</Th>
              <Th align="right">{t("Total bought")}</Th>
              <Th align="right">{t("Owes")}</Th>
              <Th>{t("Last purchase")}</Th>
              <Th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const late = c.balance > 0 && c.promise_date && c.promise_date < today;
              return (
                <tr key={c.id} className="group hover:bg-hover">
                  <Td>
                    <Link href={`/customers/${c.id}`} className="flex items-center gap-2 font-medium">
                      <Avatar name={c.name} />
                      <span className="max-w-[220px] truncate">{c.name}</span>
                      {late ? <Tag tone="red">{t("Late")}</Tag> : null}
                    </Link>
                  </Td>
                  <Td className="text-fg-2">{c.phone ?? <span className="text-fg-4">—</span>}</Td>
                  <Td align="right" className="text-fg-2">{formatMoney(c.total_sales)}</Td>
                  <Td align="right" className={c.balance > 0 ? "font-semibold text-danger" : c.balance < 0 ? "text-success" : "text-fg-3"}>
                    {c.balance > 0 ? formatMoney(c.balance) : c.balance < 0 ? `${t("Advance")} ${formatMoney(-c.balance)}` : "—"}
                  </Td>
                  <Td className="text-fg-3">{c.last_sale_date ? formatAD(c.last_sale_date, true) : "—"}</Td>
                  <Td>
                    {c.balance > 0 && c.phone ? (
                      <a href={whatsappLink(c.phone, reminderText(shop.name, c.name, c.balance))} target="_blank" rel="noreferrer" title={t("Send WhatsApp reminder")} aria-label={`Remind ${c.name} on WhatsApp`} className="flex size-7 items-center justify-center rounded-md text-success hover:bg-success-soft">
                        <IconBrandWhatsapp size={16} />
                      </a>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
          {filter !== "all" ? (
            <tfoot>
              <tr>
                <Td className="font-medium">{t("Total")}</Td>
                <Td />
                <Td />
                <Td align="right" className="font-semibold">{formatMoney(totalOwed)}</Td>
                <Td />
                <Td />
              </tr>
            </tfoot>
          ) : null}
        </Table>
      )}
    </>
  );
}
