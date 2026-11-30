import { IconDownload, IconSparkles, IconWallet } from "@tabler/icons-react";
import { NewExpenseButton } from "@/components/buttons";
import { DangerAction } from "@/components/forms/simple-forms";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/shell";
import { Card, EmptyState, Stat, Table, Tag, Td, Th } from "@/components/ui";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/constants";
import { formatAD, formatMoney } from "@/lib/format";
import { expenseCategoriesUsed, listExpenses } from "@/lib/services/expenses";
import { expensesByCategory, periodRange, type Period } from "@/lib/services/reports";
import { makeT } from "@/lib/i18n";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage(props: PageProps<"/expenses">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const sp = await props.searchParams;
  const period = (["today", "week", "month", "year", "all"].includes(String(sp.filter)) ? sp.filter : "month") as Period;
  const q = typeof sp.q === "string" ? sp.q.toLowerCase() : "";
  const { from, to } = periodRange(period);
  const rows = listExpenses(user.shopId, { from, to }).filter((e) => !q || e.category.toLowerCase().includes(q) || e.note?.toLowerCase().includes(q));
  const byCategory = expensesByCategory(user.shopId, period);
  const total = rows.reduce((s, e) => s + e.amount, 0);
  return (
    <>
      <PageHeader title={t("Expenses")} icon={<IconWallet size={16} />}>
        <a href={`/api/export/expenses?from=${from}&to=${to}`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-fg-2 hover:bg-hover">
          <IconDownload size={15} /> <span className="hidden sm:inline">{t("Export")}</span>
        </a>
        <NewExpenseButton key={String(sp.new ?? "")} categories={expenseCategoriesUsed(user.shopId)} />
      </PageHeader>
      <ListToolbar
        placeholder={t("Category or note")}
        defaultKey="month"
        filters={[
          { key: "today", label: t("Today") },
          { key: "week", label: "7 days" },
          { key: "month", label: "30 days" },
          { key: "year", label: t("Year") },
          { key: "all", label: t("All") },
        ]}
      />
      <div className="grid gap-0 @5xl:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {rows.length === 0 ? (
            <EmptyState icon={<IconWallet size={32} />} title={q ? t("No expenses match") : t("No expenses in this period")} description={t("Record rent, electricity, transport and other running costs. Or tell the AI: “bijuli bill 2300”.")} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Date")}</Th>
                  <Th>{t("Category")}</Th>
                  <Th>{t("Note")}</Th>
                  <Th>{t("Paid by")}</Th>
                  <Th align="right">{t("Amount")}</Th>
                  {user.role === "owner" ? <Th /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id} className="hover:bg-hover">
                    <Td className="text-fg-2">{formatAD(e.date, true)}</Td>
                    <Td>
                      <span className="flex items-center gap-1.5">
                        <Tag>{e.category}</Tag>
                        {e.source === "ai" ? <IconSparkles size={12} className="text-accent" /> : null}
                      </span>
                    </Td>
                    <Td className="max-w-[260px] truncate text-fg-2">
                      {e.note ?? ""}
                      {e.file_id ? <a href={`/api/files/${e.file_id}`} target="_blank" rel="noreferrer" className="ml-2 text-accent hover:underline">receipt</a> : null}
                    </Td>
                    <Td className="text-fg-2">{PAYMENT_METHOD_LABELS[e.method as PaymentMethod] ?? e.method}</Td>
                    <Td align="right" className="font-medium">{formatMoney(e.amount)}</Td>
                    {user.role === "owner" ? (
                      <Td>
                        <DangerAction kind="deleteExpense" id={e.id} label={t("Delete")} question="Delete?" size="sm" />
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
        <aside className="border-t border-line-2 p-4 @5xl:border-t-0 @5xl:border-l">
          <Card>
            <Stat label={t("Total in this period")} value={formatMoney(total)} hint={`${rows.length} expense${rows.length === 1 ? "" : "s"}`} />
          </Card>
          {byCategory.length ? (
            <div className="mt-4 flex flex-col gap-2">
              {byCategory.map((c) => {
                const share = byCategory[0].amount ? (c.amount / byCategory[0].amount) * 100 : 0;
                return (
                  <div key={c.category} className="flex flex-col gap-1">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-fg-2">{c.category}</span>
                      <span className="tabular">{formatMoney(c.amount)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-hover">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </aside>
      </div>
    </>
  );
}
