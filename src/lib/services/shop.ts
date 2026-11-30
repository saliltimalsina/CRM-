import crypto from "node:crypto";
import { all, one, run, tx } from "../db";
import { normalizePhone } from "../format";
import { assert, logActivity, type Actor } from "./core";
import { assertOwnFile } from "./files";

export type Shop = {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  pan_vat_no: string | null;
  payment_qr_file_id: number | null;
  bill_footer: string | null;
  low_stock_default: number;
};

export type User = {
  id: number;
  shop_id: number;
  name: string;
  phone: string;
  role: "owner" | "staff";
  active: number;
  session_version: number;
  language: "en" | "ne";
  created_at: string;
};

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string) {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function hasAnyShop() {
  return !!one("SELECT id FROM shops LIMIT 1");
}

export function setupShop(input: { shopName: string; ownerName: string; phone: string; password: string }) {
  const phone = normalizePhone(input.phone);
  assert(input.shopName.trim(), "Shop name is required");
  assert(input.ownerName.trim(), "Your name is required");
  assert(phone && phone.length >= 7, "Enter a valid phone number");
  assert(input.password.length >= 6, "Password must be at least 6 characters");
  assert(!one("SELECT id FROM users WHERE phone = ?", phone), "This phone number is already registered");
  return tx(() => {
    const shop = run("INSERT INTO shops (name, phone) VALUES (?, ?)", input.shopName.trim(), phone);
    const user = run(
      "INSERT INTO users (shop_id, name, phone, password_hash, role) VALUES (?, ?, ?, ?, 'owner')",
      shop.id,
      input.ownerName.trim(),
      phone,
      hashPassword(input.password),
    );
    logActivity(
      { shopId: shop.id, userId: user.id, role: "owner" },
      { entity: "shop", entityId: shop.id, action: "created", message: `Shop "${input.shopName.trim()}" was set up` },
    );
    return { shopId: shop.id, userId: user.id };
  });
}

export function authenticate(phoneRaw: string, password: string) {
  const phone = normalizePhone(phoneRaw);
  if (!phone) return null;
  const user = one<User & { password_hash: string }>("SELECT * FROM users WHERE phone = ? AND active = 1", phone);
  if (!user || !verifyPassword(password, user.password_hash)) return null;
  return user;
}

export function getShop(shopId: number) {
  return one<Shop>("SELECT * FROM shops WHERE id = ?", shopId)!;
}

export function getUser(userId: number) {
  return one<User>("SELECT id, shop_id, name, phone, role, active, session_version, language, created_at FROM users WHERE id = ?", userId);
}

export function updateShop(
  actor: Actor,
  input: { name: string; phone?: string; address?: string; panVatNo?: string; billFooter?: string; lowStockDefault?: number; paymentQrFileId?: number | null },
) {
  assert(actor.role === "owner", "Only the owner can change shop settings");
  assert(input.name.trim(), "Shop name is required");
  const current = getShop(actor.shopId);
  assertOwnFile(actor.shopId, input.paymentQrFileId);
  assert(input.lowStockDefault === undefined || (Number.isFinite(input.lowStockDefault) && input.lowStockDefault >= 0), "Low stock alert must be zero or more");
  run(
    `UPDATE shops SET name = ?, phone = ?, address = ?, pan_vat_no = ?, bill_footer = ?, low_stock_default = ?, payment_qr_file_id = ? WHERE id = ?`,
    input.name.trim(),
    input.phone?.trim() || null,
    input.address?.trim() || null,
    input.panVatNo?.trim() || null,
    input.billFooter?.trim() || null,
    input.lowStockDefault ?? current.low_stock_default,
    input.paymentQrFileId === undefined ? current.payment_qr_file_id : input.paymentQrFileId,
    actor.shopId,
  );
  logActivity(actor, { entity: "shop", entityId: actor.shopId, action: "updated", message: "Shop settings updated" });
}

export function listUsers(shopId: number) {
  return all<User>("SELECT id, shop_id, name, phone, role, active, session_version, language, created_at FROM users WHERE shop_id = ? ORDER BY role, name", shopId);
}

export function addStaff(actor: Actor, input: { name: string; phone: string; password: string; role?: "owner" | "staff" }) {
  assert(actor.role === "owner", "Only the owner can add people");
  const phone = normalizePhone(input.phone);
  assert(input.name.trim(), "Name is required");
  assert(phone && phone.length >= 7, "Enter a valid phone number");
  assert(input.password.length >= 6, "Password must be at least 6 characters");
  assert(!one("SELECT id FROM users WHERE phone = ?", phone), "This phone number is already registered");
  const user = run(
    "INSERT INTO users (shop_id, name, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)",
    actor.shopId,
    input.name.trim(),
    phone,
    hashPassword(input.password),
    input.role ?? "staff",
  );
  logActivity(actor, { entity: "user", entityId: user.id, action: "created", message: `${input.name.trim()} was added as ${input.role ?? "staff"}` });
  return user.id;
}

export function setUserActive(actor: Actor, userId: number, active: boolean) {
  assert(actor.role === "owner", "Only the owner can change access");
  assert(userId !== actor.userId, "You can't turn off your own access");
  const user = one<User>("SELECT * FROM users WHERE id = ? AND shop_id = ?", userId, actor.shopId);
  assert(user, "Person not found");
  run("UPDATE users SET active = ?, session_version = session_version + 1 WHERE id = ?", active ? 1 : 0, userId);
  logActivity(actor, { entity: "user", entityId: userId, action: active ? "enabled" : "disabled", message: `${user.name}'s access was turned ${active ? "on" : "off"}` });
}

export function changePassword(actor: Actor, current: string, next: string) {
  const user = one<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = ?", actor.userId);
  assert(user && verifyPassword(current, user.password_hash), "Current password is wrong");
  assert(next.length >= 6, "New password must be at least 6 characters");
  run("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?", hashPassword(next), actor.userId);
}

// Owner sets a new password for someone who forgot theirs; their other sessions end.
export function resetPassword(actor: Actor, userId: number, next: string) {
  assert(actor.role === "owner", "Only the owner can reset passwords");
  const user = one<User>("SELECT * FROM users WHERE id = ? AND shop_id = ?", userId, actor.shopId);
  assert(user, "Person not found");
  assert(next.length >= 6, "New password must be at least 6 characters");
  run("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?", hashPassword(next), userId);
  logActivity(actor, { entity: "user", entityId: userId, action: "password_reset", message: `${user.name}'s password was reset` });
}

export function isDeactivated(phoneRaw: string) {
  const phone = normalizePhone(phoneRaw);
  return !!phone && !!one("SELECT id FROM users WHERE phone = ? AND active = 0", phone);
}

// Each person picks their own language; a shop often has an English-reading owner and Nepali-reading staff.
export function setLanguage(actor: Actor, language: string) {
  assert(language === "en" || language === "ne", "Choose English or Nepali");
  run("UPDATE users SET language = ? WHERE id = ? AND shop_id = ?", language, actor.userId, actor.shopId);
}
