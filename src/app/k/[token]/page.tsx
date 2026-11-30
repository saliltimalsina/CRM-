import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatAD, formatBS, formatMoney } from "@/lib/format";
import { customerLedger, getCustomerByToken } from "@/lib/services/customers";
import { listSales } from "@/lib/services/sales";
import { getShop } from "@/lib/services/shop";

export const metadata: Metadata = { title: "Khata", robots: { index: false, follow: false } };

// What a customer sees from a reminder link: their balance, their history, and how to pay.
// Labels are in both English and Nepali because we don't know who opens it.
export default async function CustomerKhataPage(props: PageProps<"/k/[token]">) {
  const { token } = await props.params;
  if (!/^[A-Za-z0-9_-]{12,32}$/.test(token)) notFound();
  const customer = getCustomerByToken(token);
  if (!customer) notFound();
  const shop = getShop(customer.shop_id);
  const ledger = customerLedger(shop.id, customer.id);
  const bills = new Map(listSales(shop.id, { customerId: customer.id }).map((s) => [s.id, s.share_token]));
  const recent = [...ledger].reverse().slice(0, 40);

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 bg-bg px-4 py-6">
      <header className="flex flex-col gap-0.5">
        <h1 className="text-[18px] font-semibold">{shop.name}</h1>
        {shop.address ? <p className="text-fg-3">{shop.address}</p> : null}
        {shop.phone ? (
          <a href={`tel:${shop.phone}`} className="text-accent">
            {shop.phone}
          </a>
        ) : null}
      </header>

      <section className="rounded-lg border border-line-2 p-4">
        <p className="text-fg-2">
          Namaste {customer.name} ji 🙏
        </p>
        <p className="mt-3 text-[12px] text-fg-3">{customer.balance < 0 ? "Advance with the shop · पसलमा अग्रिम" : "You owe · तिर्न बाँकी"}</p>
        <p className={`tabular text-[28px] font-semibold ${customer.balance > 0 ? "text-danger" : "text-success"}`} data-testid="public-balance">
          {formatMoney(Math.abs(customer.balance))}
        </p>
        {customer.balance === 0 ? <p className="text-success">All settled. Dhanyabad! · सबै चुक्ता</p> : null}
      </section>

      {shop.payment_qr_file_id && customer.balance > 0 ? (
        <section className="flex flex-col items-center gap-2 rounded-lg border border-line-2 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- served from our own route, no optimisation needed */}
          <img src={`/k/${token}/qr`} alt="Payment QR" className="size-52 rounded-md object-contain" />
          <p className="text-center text-fg-2">Scan with eSewa, Khalti or your bank app to pay · QR स्क्यान गरेर तिर्नुहोस्</p>
          <p className="text-center text-[12px] text-fg-3">After paying, tell the shop so they can mark it on your khata.</p>
        </section>
      ) : null}

      <section className="flex flex-col">
        <h2 className="mb-2 text-[11px] font-semibold tracking-wide text-fg-3 uppercase">Khata · खाता</h2>
        {recent.length === 0 ? (
          <p className="text-fg-3">Nothing yet.</p>
        ) : (
          <ul className="rounded-lg border border-line-2">
            {recent.map((entry) => {
              const billToken = entry.kind === "sale" && entry.sale_id ? bills.get(entry.sale_id) : null;
              return (
                <li key={`${entry.kind}-${entry.id}`} className="flex items-start gap-3 border-b border-line px-3 py-2.5 last:border-b-0">
                  <div className="w-20 shrink-0 text-[12px] text-fg-3">
                    {formatAD(entry.date)}
                    <div>{formatBS(entry.date)}</div>
                  </div>
                  <div className="min-w-0 flex-1 text-[13px]">
                    {entry.description}
                    {billToken ? (
                      <a href={`/share/${billToken}`} className="ml-1 text-accent">
                        Bill
                      </a>
                    ) : null}
                  </div>
                  <div className="text-right">
                    {entry.debit ? <div className="tabular">{formatMoney(entry.debit)}</div> : null}
                    {entry.credit ? <div className="tabular text-success">−{formatMoney(entry.credit)}</div> : null}
                    <div className="tabular text-[11px] text-fg-3">= {entry.balance < 0 ? `adv ${formatMoney(-entry.balance)}` : formatMoney(entry.balance)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <footer className="mt-auto pt-4 text-center text-[11px] text-fg-4">Khata by {shop.name}</footer>
    </main>
  );
}
