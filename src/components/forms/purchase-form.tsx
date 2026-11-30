"use client";

import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { createPurchaseAction } from "@/app/actions";
import { formatMoney, formatQty, todayISO, toPaisa, toRupees } from "@/lib/format";
import { useT } from "../i18n";
import { FormActions } from "../modal";
import { useAction } from "../use-action";
import { Button, cx, Field, Input } from "../ui";
import { Combobox, type PickProduct } from "./bill-form";
import { MethodSelectField } from "./khata-forms";

type Line = { key: number; productId: number | null; name: string; qty: string; cost: string; byPack?: boolean };
let k = 0;
const blank = (): Line => ({ key: k++, productId: null, name: "", qty: "1", cost: "" });
const n = (v: string) => (Number.isFinite(Number.parseFloat(v)) ? Number.parseFloat(v) : 0);

export function PurchaseForm({ products, suppliers, onDone }: { products: (PickProduct & { cost_price: number })[]; suppliers: string[]; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [paid, setPaid] = useState<string | null>(null);
  const total = lines.reduce((s, l) => s + n(l.qty) * n(l.cost), 0);
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        run(
          () =>
            createPurchaseAction({
              supplierName: d.supplier,
              date: d.date,
              note: d.note,
              paid: paid === null ? total : n(paid),
              method: d.method,
              items: lines.filter((l) => l.name.trim()).map((l) => ({ productId: l.productId, name: l.name.trim(), qty: n(l.qty), unitCost: n(l.cost), byPack: !!l.byPack })),
            }),
          { onSuccess: onDone, navigate: false },
        );
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Supplier")} hint={t("Needed if you still owe them")}>
          <Input name="supplier" aria-label={t("Supplier")} list="supplier-list" placeholder={t("Wholesaler name")} />
          <datalist id="supplier-list">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label={t("Date")}>
          <Input name="date" type="date" defaultValue={todayISO()} />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-[1fr_64px_90px_28px] gap-2 text-[12px] text-fg-3">
          <span>{t("Item")}</span>
          <span>{t("Qty")}</span>
          <span>{t("Cost each")}</span>
          <span />
        </div>
        {lines.map((line, i) => {
          const product = products.find((p) => p.id === line.productId);
          const hasPack = !!product?.pack_unit && !!product.pack_size;
          return (
          <div key={line.key} className="grid grid-cols-[1fr_64px_90px_28px] items-start gap-2">
            <div className="min-w-0">
              <Combobox
                label={`Purchase item ${i + 1}`}
                value={line.name}
                placeholder={t("Product")}
                options={products.filter((p) => !line.name.trim() || p.name.toLowerCase().includes(line.name.toLowerCase()))}
                onText={(text) => update(line.key, { name: text, productId: null, byPack: false })}
                onPick={(p) => update(line.key, { name: p.name, productId: p.id, cost: p.cost_price ? String(toRupees(p.cost_price)) : line.cost, byPack: false })}
                render={(p) => ({ key: p.id, title: p.name, hint: `${p.stock} ${p.unit}` })}
              />
              {hasPack ? (
                <div className="mt-1 flex gap-1 text-[12px]" role="group" aria-label={t("Bought by")}>
                  {[false, true].map((pack) => (
                    <button
                      key={String(pack)}
                      type="button"
                      aria-pressed={!!line.byPack === pack}
                      onClick={() => update(line.key, { byPack: pack, cost: product!.cost_price ? String(Math.round(toRupees(product!.cost_price) * (pack ? product!.pack_size! : 1) * 100) / 100) : line.cost })}
                      className={cx("h-7 rounded border px-2", !!line.byPack === pack ? "border-accent bg-accent-soft text-accent" : "border-line-2 text-fg-3")}
                    >
                      {pack ? `${product!.pack_unit} (${formatQty(product!.pack_size!)})` : product!.unit}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <Input aria-label={`Purchase quantity ${i + 1}`} type="number" min="0" step="any" value={line.qty} onChange={(e) => update(line.key, { qty: e.target.value })} />
            <Input aria-label={`Cost ${i + 1}`} type="number" min="0" step="any" value={line.cost} onChange={(e) => update(line.key, { cost: e.target.value })} />
            <button type="button" aria-label={t("Remove")} className="flex size-8 items-center justify-center rounded text-fg-3 hover:text-danger" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== line.key) : [blank()]))}>
              <IconTrash size={14} />
            </button>
          </div>
          );
        })}
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setLines((ls) => [...ls, blank()])}>
          <IconPlus size={14} /> {t("Add item")}
        </Button>
      </div>
      <div className="flex items-center justify-between border-t border-line-2 pt-2 font-semibold">
        <span>{t("Total")}</span>
        <span className="tabular">{formatMoney(toPaisa(total))}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Paid to supplier (Rs)")} hint={paid !== null && n(paid) < total ? t("{amount} goes on their khata", { amount: formatMoney(toPaisa(total - n(paid))) }) : undefined}>
          <Input aria-label={t("Paid to supplier (Rs)")} type="number" min="0" step="any" value={paid === null ? String(total) : paid} onChange={(e) => setPaid(e.target.value)} />
        </Field>
        <MethodSelectField />
      </div>
      <Field label={t("Note")}>
        <Input name="note" />
      </Field>
      <p className="text-[12px] text-fg-3">{t("Stock goes up and cost prices are updated. New items become products automatically.")}</p>
      <FormActions pending={pending} submitLabel={t("Save purchase")} onCancel={onDone} />
    </form>
  );
}
