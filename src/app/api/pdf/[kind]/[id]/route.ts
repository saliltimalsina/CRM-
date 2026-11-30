import { quotationToBill, saleToBill } from "@/lib/bills";
import { renderBillPdf } from "@/lib/pdf";
import { getQuotation } from "@/lib/services/quotations";
import { getSale } from "@/lib/services/sales";
import { getShop } from "@/lib/services/shop";
import { currentUser } from "@/lib/session";

export async function GET(request: Request, context: RouteContext<"/api/pdf/[kind]/[id]">) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { kind, id } = await context.params;
  const shop = getShop(user.shopId);
  let bill;
  if (kind === "sale") {
    const sale = getSale(user.shopId, Number(id));
    if (!sale) return new Response("Not found", { status: 404 });
    bill = saleToBill(sale);
  } else if (kind === "quotation") {
    const quotation = getQuotation(user.shopId, Number(id));
    if (!quotation) return new Response("Not found", { status: 404 });
    bill = quotationToBill(quotation);
  } else {
    return new Response("Not found", { status: 404 });
  }
  const pdf = await renderBillPdf(shop, bill);
  const download = new URL(request.url).searchParams.has("download");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${bill.number}.pdf"`,
    },
  });
}
