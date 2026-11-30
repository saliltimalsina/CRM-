import { resetDb } from "@/lib/db";
import type { Actor } from "@/lib/services/core";
import { setupShop } from "@/lib/services/shop";

export function freshShop(): Actor {
  resetDb();
  const { shopId, userId } = setupShop({ shopName: "Test Pasal", ownerName: "Owner", phone: "9800000001", password: "secret123" });
  return { shopId, userId, role: "owner" };
}

export const rs = (rupees: number) => rupees * 100;
