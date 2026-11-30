import { quotationToBill, saleToBill } from "@/lib/bills";
import { renderBillPdf } from "@/lib/pdf";
import { getQuotationByToken } from "@/lib/services/quotations";
import { getSaleByToken } from "@/lib/services/sales";
import { getShop } from "@/lib/services/shop";

// Public link sent to customers on WhatsApp; the random token is the only key.
export async function GET(_request: Request, context: RouteContext<"/share/[token]">) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{12,32}$/.test(token)) return new Response("Not found", { status: 404 });
  const sale = getSaleByToken(token);
  const quotation = sale ? null : getQuotationByToken(token);
  if ((!sale || sale.voided) && !quotation) return new Response("This bill is not available.", { status: 404 });
  const shop = getShop(sale?.shop_id ?? quotation!.shop_id);
  const bill = sale ? saleToBill(sale) : quotationToBill(quotation!);
  const pdf = await renderBillPdf(shop, bill);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${bill.number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
