import { getCustomerByToken } from "@/lib/services/customers";
import { getFile, readFileBytes } from "@/lib/services/files";
import { getShop } from "@/lib/services/shop";

// The shop's payment QR, shown on a customer's khata page. The customer's token is the only key.
export async function GET(_request: Request, context: RouteContext<"/k/[token]/qr">) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{12,32}$/.test(token)) return new Response("Not found", { status: 404 });
  const customer = getCustomerByToken(token);
  if (!customer) return new Response("Not found", { status: 404 });
  const shop = getShop(customer.shop_id);
  const file = shop.payment_qr_file_id ? getFile(shop.id, shop.payment_qr_file_id) : undefined;
  if (!file || !file.mime.startsWith("image/")) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(readFileBytes(file)), {
    headers: { "Content-Type": file.mime, "Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex" },
  });
}
