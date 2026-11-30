import { formatMoney } from "./format";
import type { BillDoc } from "./pdf";
import { getQuotation } from "./services/quotations";
import { getSale } from "./services/sales";

type Sale = NonNullable<ReturnType<typeof getSale>>;
type Quotation = NonNullable<ReturnType<typeof getQuotation>>;

export function saleToBill(sale: Sale): BillDoc {
  return {
    kind: "INVOICE",
    number: sale.number,
    date: sale.date,
    extraDateLabel: "Pay by",
    extraDate: sale.due > 0 ? sale.due_date : null,
    customerName: sale.customer_name,
    customerPhone: sale.customer_phone,
    items: sale.items.map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unit_price, discount: i.discount, amount: i.amount, unit: i.unit })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total,
    paid: sale.paid,
    returned: sale.returned,
    due: Math.max(0, sale.due),
    note: sale.note,
    status: sale.status,
  };
}

export function quotationToBill(q: Quotation): BillDoc {
  return {
    kind: "QUOTATION",
    number: q.number,
    date: q.date,
    extraDateLabel: "Valid until",
    extraDate: q.valid_until,
    customerName: q.customer_name,
    customerPhone: q.customer_phone,
    items: q.items.map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unit_price, discount: i.discount, amount: i.amount })),
    subtotal: q.subtotal,
    discount: q.discount,
    total: q.total,
    note: q.note,
  };
}

export function appUrl(path: string, origin?: string | null) {
  const base = process.env.APP_URL?.replace(/\/$/, "") || origin || "http://localhost:3000";
  return `${base}${path}`;
}

export function saleShareText(shopName: string, sale: Sale, link: string) {
  const lines = [
    `Namaste${sale.customer_name ? " " + sale.customer_name : ""}! 🙏`,
    `${shopName} bill ${sale.number}: ${formatMoney(sale.total)}.`,
  ];
  if (sale.paid > 0) lines.push(`Paid: ${formatMoney(sale.paid)}.`);
  if (sale.due > 0) lines.push(`Remaining: ${formatMoney(sale.due)}.`);
  lines.push(`View bill: ${link}`, "Dhanyabad!");
  return lines.join("\n");
}

export function quotationShareText(shopName: string, q: Quotation, link: string) {
  return [`Namaste${q.customer_name ? " " + q.customer_name : ""}! 🙏`, `${shopName} quotation ${q.number}: ${formatMoney(q.total)}.`, `View: ${link}`, "Dhanyabad!"].join("\n");
}

// Romanized Nepali reads on every phone; the link opens the customer's own khata with the shop's QR.
export function reminderText(shopName: string, name: string, balance: number, link?: string | null, festival?: string | null) {
  const lines = [`Namaste ${name} ji! 🙏`];
  if (festival) lines.push(`${festival} aaudai cha.`);
  lines.push(`${shopName} ma tapai ko ${formatMoney(balance)} baaki cha. Suvidha anusar tirnu hola.`);
  if (link) lines.push(`Khata herna ra QR bata tirna: ${link}`);
  lines.push("Dhanyabad!");
  return lines.join("\n");
}

export type DaySummaryInput = {
  shopName: string;
  dateBS: string;
  salesTotal: number;
  salesCount: number;
  cashIn: number;
  digitalIn: number;
  bankIn: number;
  udhaaroGiven: number;
  expenses: number;
  expectedCash: number;
  totalUdhaaro: number;
  payable: number;
  lowStock: { name: string; stock: string }[];
};

// The owner's end-of-day message, in Romanized Nepali or Devanagari.
export function daySummaryText(d: DaySummaryInput, script: "roman" | "devanagari" = "roman") {
  const low = d.lowStock.slice(0, 5);
  if (script === "devanagari") {
    return [
      `${d.shopName} · ${d.dateBS}`,
      `आजको बिक्री: ${formatMoney(d.salesTotal)} (${d.salesCount} बिल)`,
      `पैसा आयो: नगद ${formatMoney(d.cashIn)}, QR ${formatMoney(d.digitalIn)}, बैंक ${formatMoney(d.bankIn)}`,
      `नयाँ उधारो: ${formatMoney(d.udhaaroGiven)}`,
      `खर्च: ${formatMoney(d.expenses)}`,
      `गल्लामा हुनुपर्ने नगद: ${formatMoney(d.expectedCash)}`,
      `जम्मा उठाउन बाँकी: ${formatMoney(d.totalUdhaaro)}`,
      d.payable ? `सप्लायरलाई तिर्न बाँकी: ${formatMoney(d.payable)}` : "",
      low.length ? `स्टक कम: ${low.map((p) => `${p.name} (${p.stock})`).join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    `${d.shopName} · ${d.dateBS}`,
    `Aaja ko bikri: ${formatMoney(d.salesTotal)} (${d.salesCount} bill)`,
    `Paisa aayo: cash ${formatMoney(d.cashIn)}, QR ${formatMoney(d.digitalIn)}, bank ${formatMoney(d.bankIn)}`,
    `Naya udhaaro: ${formatMoney(d.udhaaroGiven)}`,
    `Kharcha: ${formatMoney(d.expenses)}`,
    `Galla ma hunu parne cash: ${formatMoney(d.expectedCash)}`,
    `Jamma uthauna baaki: ${formatMoney(d.totalUdhaaro)}`,
    d.payable ? `Supplier lai tirna baaki: ${formatMoney(d.payable)}` : "",
    low.length ? `Stock kam: ${low.map((p) => `${p.name} (${p.stock})`).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
