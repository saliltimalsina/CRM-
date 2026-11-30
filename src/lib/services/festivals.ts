import { all, one, run } from "../db";
import { addDays, bsToISO, daysBetween, fiscalYearRange, formatAD, isISODate, toBS, todayISO } from "../format";
import { assert, logActivity, type Actor } from "./core";

// Dashain and Tihar follow the lunar calendar, so only dates already published are built in.
// Owners add later years in Settings once the government calendar is out.
const BUILT_IN: { name: string; date: string }[] = [
  { name: "Dashain (Vijaya Dashami)", date: "2026-10-21" },
  { name: "Tihar (Laxmi Puja)", date: "2026-11-08" },
  { name: "Dashain (Vijaya Dashami)", date: "2027-10-10" },
  { name: "Tihar (Laxmi Puja)", date: "2027-10-29" },
];

// Shops chase udhaaro in the weeks before a festival or before the books close.
export const REMIND_DAYS_BEFORE = 21;

export type Festival = { id: number | null; name: string; date: string; builtIn: boolean };

function computed(today: string): Festival[] {
  const bsYear = toBS(today).getYear();
  const fiscal = fiscalYearRange(today);
  return [
    { id: null, name: "Nepali New Year", date: bsToISO(bsYear + 1, 0, 1), builtIn: true },
    { id: null, name: "Fiscal year end", date: fiscal.to, builtIn: true },
  ];
}

export function listFestivals(shopId: number, today = todayISO()): Festival[] {
  const custom = all<{ id: number; name: string; date: string }>("SELECT id, name, date FROM festivals WHERE shop_id = ? ORDER BY date", shopId);
  const merged = [...BUILT_IN.map((f) => ({ ...f, id: null, builtIn: true })), ...computed(today), ...custom.map((f) => ({ ...f, builtIn: false }))];
  return merged.filter((f) => f.date >= addDays(today, -1)).sort((a, b) => a.date.localeCompare(b.date));
}

export function upcomingFestival(shopId: number, today = todayISO()) {
  const next = listFestivals(shopId, today).find((f) => f.date >= today);
  if (!next) return null;
  const daysLeft = daysBetween(today, next.date);
  return daysLeft <= REMIND_DAYS_BEFORE ? { ...next, daysLeft } : null;
}

export function addFestival(actor: Actor, input: { name: string; date: string }) {
  assert(actor.role === "owner", "Only the owner can change festival dates");
  const name = input.name.trim();
  assert(name, "Festival name is required");
  assert(isISODate(input.date), "Choose a date");
  const result = run("INSERT INTO festivals (shop_id, name, date) VALUES (?, ?, ?)", actor.shopId, name.slice(0, 60), input.date);
  logActivity(actor, { entity: "festival", entityId: result.id, action: "created", message: `Festival reminder added: ${name} on ${formatAD(input.date, true)}` });
  return result.id;
}

export function deleteFestival(actor: Actor, id: number) {
  assert(actor.role === "owner", "Only the owner can change festival dates");
  const row = one<{ name: string }>("SELECT name FROM festivals WHERE id = ? AND shop_id = ?", id, actor.shopId);
  assert(row, "Festival not found");
  run("DELETE FROM festivals WHERE id = ?", id);
  logActivity(actor, { entity: "festival", entityId: id, action: "deleted", message: `Festival reminder removed: ${row.name}` });
}
