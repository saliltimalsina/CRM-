"use client";

import { useState } from "react";
import { updateShopAction } from "@/app/actions";
import { useAction } from "@/components/use-action";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";

type Shop = { name: string; phone: string | null; address: string | null; pan_vat_no: string | null; bill_footer: string | null; low_stock_default: number; payment_qr_file_id: number | null };

export function ShopForm({ shop }: { shop: Shop }) {
  const { run, pending } = useAction();
  const toast = useToast();
  const [qrId, setQrId] = useState<number | null>(shop.payment_qr_file_id);
  const [uploading, setUploading] = useState(false);

  async function upload(file: File) {
    if (!["image/png", "image/jpeg"].includes(file.type)) return toast("error", "Use a PNG or JPG image of your QR code");
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const response = await fetch("/api/upload", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setQrId(data.id);
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        run(() => updateShopAction({ name: d.name, phone: d.phone, address: d.address, panVatNo: d.panVatNo, billFooter: d.billFooter, lowStockDefault: Number(d.lowStockDefault) || 0, paymentQrFileId: qrId }));
      }}
    >
      <div className="grid gap-3 @xl:grid-cols-2">
        <Field label="Shop name">
          <Input name="name" required defaultValue={shop.name} />
        </Field>
        <Field label="Phone">
          <Input name="phone" defaultValue={shop.phone ?? ""} />
        </Field>
        <Field label="Address">
          <Input name="address" defaultValue={shop.address ?? ""} />
        </Field>
        <Field label="PAN / VAT number" hint="Printed on bills">
          <Input name="panVatNo" defaultValue={shop.pan_vat_no ?? ""} />
        </Field>
        <Field label="Low stock alert (default)" hint="Products alert at or below this quantity">
          <Input name="lowStockDefault" type="number" min="0" defaultValue={shop.low_stock_default} />
        </Field>
        <Field label="Payment QR (eSewa / Khalti / Fonepay)" hint="Printed on every bill so customers can scan and pay">
          <div className="flex items-center gap-2">
            {qrId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/files/${qrId}`} alt="Payment QR" className="size-12 rounded border border-line-2 object-contain" />
            ) : null}
            <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-line-2 px-3 text-fg-2 hover:bg-hover">
              {uploading ? "Uploading…" : qrId ? "Change" : "Upload QR"}
              <input type="file" accept="image/png,image/jpeg" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            {qrId ? (
              <Button size="sm" variant="ghost" onClick={() => setQrId(null)}>
                Remove
              </Button>
            ) : null}
          </div>
        </Field>
      </div>
      <Field label="Bill footer message">
        <Textarea name="billFooter" defaultValue={shop.bill_footer ?? ""} placeholder="Thank you for shopping with us! · Dhanyabad!" />
      </Field>
      <div>
        <Button type="submit" variant="primary" disabled={pending || uploading}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
  );
}
