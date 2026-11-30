import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));

const { currentUser, decodeSession, encodeSession, startSession } = await import("@/lib/session");
const { addStaff, setUserActive } = await import("@/lib/services/shop");
const { freshShop } = await import("./helpers");

beforeEach(() => jar.clear());

describe("session cookie", () => {
  it("round-trips and expires after 30 days", () => {
    const now = Date.UTC(2026, 10, 30);
    const token = encodeSession(7, 1, now);
    expect(decodeSession(token, now + 1000)).toEqual({ userId: 7, version: 1 });
    expect(decodeSession(token, now + 31 * 86400_000)).toBeNull();
  });

  it("rejects tampered payloads, bad signatures and junk", () => {
    const token = encodeSession(7);
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ u: 1, e: Date.now() + 1e9 })).toString("base64url");
    expect(decodeSession(`${forged}.${sig}`)).toBeNull();
    expect(decodeSession(`${payload}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(decodeSession(`${payload}.x`)).toBeNull();
    expect(decodeSession(`${payload}`)).toBeNull();
    expect(decodeSession("")).toBeNull();
    expect(decodeSession(undefined)).toBeNull();
    expect(decodeSession("...")).toBeNull();
  });

  it("refuses to run in production without a strong SESSION_SECRET", () => {
    const env = { NODE_ENV: process.env.NODE_ENV, SESSION_SECRET: process.env.SESSION_SECRET };
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("SESSION_SECRET", "short");
      expect(() => encodeSession(1)).toThrow("SESSION_SECRET");
    } finally {
      vi.unstubAllEnvs();
      expect(process.env.NODE_ENV).toBe(env.NODE_ENV);
    }
  });

  it("a deactivated user's existing cookie stops working immediately", async () => {
    const owner = freshShop();
    const staffId = addStaff(owner, { name: "S", phone: "9811111111", password: "secret123" });
    await startSession(staffId);
    expect((await currentUser())?.userId).toBe(staffId);
    setUserActive(owner, staffId, false);
    expect(await currentUser()).toBeNull();
  });
});
