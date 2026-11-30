import NepaliDate from "nepali-date-converter";

export const SHOP_TIME_ZONE = "Asia/Kathmandu";

export function toPaisa(rupees: number) {
  return Math.round(rupees * 100);
}

export function toRupees(paisa: number) {
  return paisa / 100;
}

// Nepali grouping: last three digits, then pairs (1,00,000).
export function groupNepali(integer: string) {
  if (integer.length <= 3) return integer;
  const last3 = integer.slice(-3);
  const rest = integer.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
}

export function formatAmount(paisa: number) {
  const negative = paisa < 0;
  const abs = Math.abs(Math.round(paisa));
  const integer = Math.floor(abs / 100).toString();
  const fraction = abs % 100;
  const body = groupNepali(integer) + (fraction ? "." + String(fraction).padStart(2, "0") : "");
  return (negative ? "-" : "") + body;
}

export function formatMoney(paisa: number) {
  const text = formatAmount(paisa);
  return text.startsWith("-") ? `-Rs ${text.slice(1)}` : `Rs ${text}`;
}

export function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

// Business dates are plain YYYY-MM-DD in Nepal time, never UTC.
export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function isISODate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function toBS(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new NepaliDate(new Date(y, m - 1, d));
}

export function formatBS(iso: string, lang: "en" | "np" = "en") {
  try {
    return toBS(iso).format("DD MMMM YYYY", lang);
  } catch {
    return "";
  }
}

const AD_SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const AD_LONG = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function formatAD(iso: string, withYear = false) {
  const date = new Date(iso + "T00:00:00Z");
  return (withYear ? AD_LONG : AD_SHORT).format(date);
}

export function formatDateBoth(iso: string) {
  return `${formatAD(iso, true)} · ${formatBS(iso)}`;
}

export function relativeTime(timestamp: string, now = Date.now()) {
  const then = Date.parse(timestamp.includes("T") ? timestamp : timestamp.replace(" ", "T") + "Z");
  const seconds = Math.round((now - then) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(then).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Nepali mobile numbers are 10 digits starting with 9; wa.me needs the 977 country code.
export function normalizePhone(raw: string | null | undefined) {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "").replace(/^0+/, "");
  if (!digits) return null;
  // "+977 98…" and "98…" are the same Nepali mobile.
  if (digits.length === 13 && digits.startsWith("977")) return digits.slice(3);
  return digits;
}

export function whatsappLink(phone: string | null | undefined, text: string) {
  const digits = normalizePhone(phone);
  const target = digits ? (digits.length === 10 && digits.startsWith("9") ? "977" + digits : digits) : "";
  return `https://wa.me/${target}?text=${encodeURIComponent(text)}`;
}

export function bsToISO(year: number, monthIndex: number, day: number) {
  const ad = new NepaliDate(year, monthIndex, day).getAD();
  return `${ad.year}-${String(ad.month + 1).padStart(2, "0")}-${String(ad.date).padStart(2, "0")}`;
}

// The BS month that contains `iso`, shifted by `offset` months. Shops close their books by BS month.
export function bsMonthRange(iso: string, offset = 0) {
  const bs = toBS(iso);
  let year = bs.getYear();
  let month = bs.getMonth() + offset;
  year += Math.floor(month / 12);
  month = ((month % 12) + 12) % 12;
  const from = bsToISO(year, month, 1);
  const next = month === 11 ? bsToISO(year + 1, 0, 1) : bsToISO(year, month + 1, 1);
  return { from, to: addDays(next, -1), label: new NepaliDate(year, month, 1).format("MMMM YYYY") };
}

// Nepal's fiscal year runs Shrawan 1 to the end of Ashadh.
export function fiscalYearRange(iso: string) {
  const bs = toBS(iso);
  const startYear = bs.getMonth() >= 3 ? bs.getYear() : bs.getYear() - 1;
  return { from: bsToISO(startYear, 3, 1), to: addDays(bsToISO(startYear + 1, 3, 1), -1), label: `FY ${startYear}/${String(startYear + 1).slice(-2)}` };
}

export function daysBetween(fromISO: string, toISO: string) {
  return Math.round((Date.parse(toISO + "T00:00:00Z") - Date.parse(fromISO + "T00:00:00Z")) / 86_400_000);
}

function nepaliMobile(phone: string | null | undefined) {
  const digits = normalizePhone(phone);
  if (!digits) return "";
  return digits.length === 10 && digits.startsWith("9") ? "977" + digits : digits;
}

// Viber can't prefill a chosen contact; it opens the share sheet with the text and the owner picks the person.
export function viberLink(text: string) {
  return `viber://forward?text=${encodeURIComponent(text)}`;
}

// Sends from the owner's own phone, so it reaches customers without smartphones at no cost to the app.
export function smsLink(phone: string | null | undefined, text: string) {
  const target = nepaliMobile(phone);
  return `sms:${target ? "+" + target : ""}?body=${encodeURIComponent(text)}`;
}
