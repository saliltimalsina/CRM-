import "server-only";
import { headers } from "next/headers";
import { appUrl } from "./bills";

// Links sent to customers must point at the address they can reach; APP_URL wins when it is set.
export async function publicUrl(path: string) {
  const h = await headers();
  const host = h.get("host");
  return appUrl(path, host ? `${h.get("x-forwarded-proto") ?? "http"}://${host}` : null);
}
