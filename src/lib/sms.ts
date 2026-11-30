import "server-only";
import { normalizePhone } from "./format";

// Bulk SMS costs money per message, so it is off unless the shop sets its own Sparrow SMS keys.
// Without keys, reminders still go by SMS from the owner's phone (sms: links), WhatsApp or Viber.
export function smsConfig() {
  const provider = process.env.SMS_PROVIDER ?? (process.env.SPARROW_SMS_TOKEN ? "sparrow" : "");
  return {
    provider,
    enabled: provider === "mock" || (provider === "sparrow" && !!process.env.SPARROW_SMS_TOKEN && !!process.env.SPARROW_SMS_FROM),
  };
}

export const sentInTests: { to: string; text: string }[] = [];

export async function sendSms(phone: string | null | undefined, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const config = smsConfig();
  if (!config.enabled) return { ok: false, error: "SMS sending is not set up" };
  const to = normalizePhone(phone);
  if (!to || to.length !== 10 || !to.startsWith("9")) return { ok: false, error: "Not a Nepali mobile number" };
  if (config.provider === "mock") {
    sentInTests.push({ to, text });
    return { ok: true };
  }
  try {
    const response = await fetch("https://api.sparrowsms.com/v2/sms/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: process.env.SPARROW_SMS_TOKEN, from: process.env.SPARROW_SMS_FROM, to, text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return { ok: true };
    const body = (await response.json().catch(() => null)) as { response?: string } | null;
    return { ok: false, error: body?.response ?? `SMS failed (${response.status})` };
  } catch {
    return { ok: false, error: "Could not reach the SMS service" };
  }
}
