import crypto from "node:crypto";
import { PAYMENT_METHODS, type PaymentMethod } from "../constants";
import { run } from "../db";

export type Source = "manual" | "ai";

export type Actor = {
  shopId: number;
  userId: number | null;
  role: "owner" | "staff";
  source?: Source;
};

// Message safe to show to the shop owner as-is.
export class UserError extends Error {}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new UserError(message);
}

export function shareToken() {
  return crypto.randomBytes(12).toString("base64url");
}

export function logActivity(
  actor: Actor,
  entry: { entity: string; entityId?: number | null; customerId?: number | null; action: string; message: string },
) {
  run(
    `INSERT INTO activity (shop_id, user_id, source, entity, entity_id, customer_id, action, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    actor.shopId,
    actor.userId,
    actor.source ?? "manual",
    entry.entity,
    entry.entityId ?? null,
    entry.customerId ?? null,
    entry.action,
    entry.message,
  );
}

export { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "../constants";

export function asPaymentMethod(value: unknown): PaymentMethod {
  return PAYMENT_METHODS.includes(value as PaymentMethod) ? (value as PaymentMethod) : "cash";
}
