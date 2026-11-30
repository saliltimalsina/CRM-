import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor } from "./services/core";
import { getUser } from "./services/shop";

const COOKIE = "khata_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function secret() {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) return value;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set (32+ characters)");
  return "dev-only-secret-change-me-dev-only-secret";
}

function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function encodeSession(userId: number, version = 1, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ u: userId, v: version, e: now + MAX_AGE_SECONDS * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(token: string | undefined, now = Date.now()): { userId: number; version: number } | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: number; v?: number; e: number };
    return data.e > now ? { userId: data.u, version: data.v ?? 1 } : null;
  } catch {
    return null;
  }
}

export async function startSession(userId: number) {
  const store = await cookies();
  store.set(COOKIE, encodeSession(userId, getUser(userId)?.session_version ?? 1), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

// Re-sign this device's cookie with the user's current session version.
export async function refreshSession() {
  const store = await cookies();
  const session = decodeSession(store.get(COOKIE)?.value);
  if (session) await startSession(session.userId);
}

export async function endSession() {
  const store = await cookies();
  store.delete(COOKIE);
}

export type SessionUser = Actor & { name: string; phone: string; language: "en" | "ne" };

export async function currentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const session = decodeSession(store.get(COOKIE)?.value);
  if (!session) return null;
  const user = getUser(session.userId);
  // A bumped version (access turned off, password changed) ends every older session.
  if (!user || !user.active || user.session_version !== session.version) return null;
  return { shopId: user.shop_id, userId: user.id, role: user.role, name: user.name, phone: user.phone, language: user.language === "ne" ? "ne" : "en" };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireOwner(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "owner") redirect("/");
  return user;
}
