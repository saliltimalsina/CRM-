import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { formatAD, formatAmount, formatBS, formatQty } from "@/lib/format";
import { makeT } from "@/lib/i18n";
import { getSale } from "@/lib/services/sales";
import { getShop } from "@/lib/services/shop";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Print bill" };

// A receipt sized for cheap 58mm / 80mm thermal printers: one narrow column, black on white, no colours.
export default async function PrintSalePage(props: PageProps<"/print/sale/[id]">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const { id } = await props.params;
  const sp = await props.searchParams;
  const width = sp.w === "80" ? 80 : 58;
  const sale = getSale(user.shopId, Number(id));
  if (!sale) notFound();
  const shop = getShop(user.shopId);
  const chars = width === 80 ? "text-[12px]" : "text-[10.5px]";

  return (
    <div className="min-h-dvh bg-white text-black">
      <style>{`
        @page { size: ${width}mm auto; margin: 2mm; }
        @media print { .no-print { display: none !important; } html, body { background: white !important; } }
      `}</style>
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-[#ddd] p-3 text-[13px]">
        <PrintButton auto={sp.auto === "1"} label={t("Print")} />
        <span className="ml-2">{t("Paper")}:</span>
        <Link href={`/print/sale/${sale.id}?w=58`} className={width === 58 ? "font-semibold underline" : "text-[#555]"}>
          58mm
        </Link>
        <Link href={`/print/sale/${sale.id}?w=80`} className={width === 80 ? "font-semibold underline" : "text-[#555]"}>
          80mm
        </Link>
        <Link href={`/sales/${sale.id}`} className="ml-auto text-[#555]">
          ← {t("Back to bill")}
        </Link>
      </div>
      <div className={`mx-auto py-2 font-mono leading-snug ${chars}`} style={{ width: `${width - 4}mm` }} data-testid="receipt">
        <div className="text-center">
          <div className="text-[1.3em] font-bold">{shop.name}</div>
          {shop.address ? <div>{shop.address}</div> : null}
          {shop.phone ? <div>Ph: {shop.phone}</div> : null}
          {shop.pan_vat_no ? <div>PAN: {shop.pan_vat_no}</div> : null}
          <div className="mt-1 font-bold">{sale.voided ? "CANCELLED" : sale.kind === "opening" ? "OLD UDHAARO" : "BILL / ESTIMATE"}</div>
        </div>
        <div className="my-1 border-t border-dashed border-black" />
        <div className="flex justify-between">
          <span>{sale.number}</span>
          <span>{formatAD(sale.date, true)}</span>
        </div>
        <div className="text-right">{formatBS(sale.date)} BS</div>
        <div>{sale.customer_name ?? "Walk-in"}</div>
        {sale.customer_phone ? <div>{sale.customer_phone}</div> : null}
        <div className="my-1 border-t border-dashed border-black" />
        {sale.items.map((item) => (
          <div key={item.id} className="mb-0.5">
            <div className="break-words">{item.name}</div>
            <div className="flex justify-between">
              <span>
                {formatQty(item.qty)}
                {item.pack_unit ? ` ${item.pack_unit}` : item.unit && item.unit !== "pcs" ? ` ${item.unit}` : ""} x {formatAmount(item.unit_price)}
                {item.discount ? ` -${formatAmount(item.discount)}` : ""}
              </span>
              <span>{formatAmount(item.amount)}</span>
            </div>
          </div>
        ))}
        <div className="my-1 border-t border-dashed border-black" />
        {sale.discount ? (
          <>
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatAmount(sale.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Discount</span>
              <span>-{formatAmount(sale.discount)}</span>
            </div>
          </>
        ) : null}
        <div className="flex justify-between text-[1.2em] font-bold">
          <span>TOTAL Rs</span>
          <span>{formatAmount(sale.total)}</span>
        </div>
        {sale.returned ? (
          <div className="flex justify-between">
            <span>Returned</span>
            <span>-{formatAmount(sale.returned)}</span>
          </div>
        ) : null}
        <div className="flex justify-between">
          <span>Paid</span>
          <span>{formatAmount(sale.paid)}</span>
        </div>
        {sale.due > 0 ? (
          <div className="flex justify-between font-bold">
            <span>Baaki (due)</span>
            <span>{formatAmount(sale.due)}</span>
          </div>
        ) : null}
        {shop.payment_qr_file_id && sale.due > 0 ? (
          <div className="mt-2 flex flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- printed as-is */}
            <img src={`/api/files/${shop.payment_qr_file_id}`} alt="Payment QR" style={{ width: `${Math.min(40, width - 18)}mm` }} />
            <div>Scan to pay</div>
          </div>
        ) : null}
        <div className="my-1 border-t border-dashed border-black" />
        <div className="text-center">{shop.bill_footer || "Dhanyabad! Thank you!"}</div>
      </div>
    </div>
  );
}
