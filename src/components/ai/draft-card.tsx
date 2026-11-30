"use client";

import { IconAlertTriangle, IconCheck, IconPlus, IconTrash } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { commitDraftAction } from "@/app/actions";
import type { CustomerRef, Draft, DraftItem, SupplierRef } from "@/lib/ai/types";
import { formatMoney, toPaisa } from "@/lib/format";
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/constants";
import { useT } from "../i18n";
import { useAction } from "../use-action";
import { Button, cx, Input, Select, Tag } from "../ui";

const TITLES: Record<Draft["type"], string> = {
  sale: "New sale",
  quotation: "New quotation",
  payment: "Payment received",
  expense: "New expense",
  purchase: "Stock purchase",
  customer: "New customer",
  product: "Product",
  supplier_payment: "Paid to supplier",
  opening_balances: "Old khata (udhaaro)",
};

const num = (value: string) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2">
      <span className="text-[12px] text-fg-3">{t(label)}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function MethodSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Payment method">
      {PAYMENT_METHODS.map((m) => (
        <option key={m} value={m}>
          {PAYMENT_METHOD_LABELS[m]}
        </option>
      ))}
    </Select>
  );
}

function CustomerField({ value, onChange, allowNone }: { value: CustomerRef | null; onChange: (v: CustomerRef | null) => void; allowNone: boolean }) {
  const options = value ? [...(value.id ? [{ id: value.id, name: value.name, phone: value.phone }] : []), ...value.candidates.filter((c) => c.id !== value.id)] : [];
  const unresolved = value?.status === "ambiguous" && !value.id;
  const selectValue = value === null ? "none" : value.id ? String(value.id) : unresolved ? "" : "new";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <Select
          aria-label="Customer"
          value={selectValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "none") onChange(null);
            else if (v === "new") onChange({ id: null, name: value?.name ?? "", phone: value?.phone ?? null, balance: null, status: "new", candidates: value?.candidates ?? [] });
            else if (!v) return;
            else {
              const picked = options.find((o) => String(o.id) === v)!;
              onChange({ ...value!, id: picked.id, name: picked.name, phone: picked.phone, status: "matched", balance: picked.id === value?.id ? value.balance : null });
            }
          }}
        >
          {unresolved ? (
            <option value="" disabled>
              Which {value?.name}? Choose…
            </option>
          ) : null}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.phone ? ` · ${o.phone}` : ""}
            </option>
          ))}
          <option value="new">{value && !value.id && value.name ? `New customer: ${value.name}` : "New customer…"}</option>
          {allowNone ? <option value="none">Walk-in (no name)</option> : null}
        </Select>
      </div>
      {value && !value.id && !unresolved ? (
        <div className="grid grid-cols-2 gap-1.5">
          <Input aria-label="New customer name" placeholder="Name" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
          <Input aria-label="New customer phone" placeholder="Phone (optional)" inputMode="tel" value={value.phone ?? ""} onChange={(e) => onChange({ ...value, phone: e.target.value || null })} />
        </div>
      ) : null}
      {value?.status === "ambiguous" && !value.id ? <span className="text-[12px] text-warning">More than one customer matches. Pick the right one above.</span> : null}
      {value?.id && value.balance ? <span className="text-[12px] text-fg-3">Already owes {formatMoney(toPaisa(value.balance))}</span> : null}
    </div>
  );
}

function SupplierField({ value, onChange }: { value: SupplierRef | null; onChange: (v: SupplierRef | null) => void }) {
  const options = value ? [...(value.id ? [{ id: value.id, name: value.name }] : []), ...value.candidates.filter((c) => c.id !== value.id)] : [];
  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label="Supplier"
        value={value?.id ? String(value.id) : ""}
        onChange={(e) => {
          const picked = options.find((o) => String(o.id) === e.target.value);
          if (picked) onChange({ id: picked.id, name: picked.name, balance: picked.id === value?.id ? value.balance : null, status: "matched", candidates: value?.candidates ?? [] });
        }}
      >
        <option value="" disabled>
          {value?.name ? `${value.name}: choose a saved supplier…` : "Choose supplier…"}
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
      {value?.id && value.balance !== null ? <span className="text-[12px] text-fg-3">You owe {formatMoney(toPaisa(value.balance))}</span> : null}
    </div>
  );
}

function ItemsEditor({ items, onChange, priceLabel = "Rate" }: { items: DraftItem[]; onChange: (items: DraftItem[]) => void; priceLabel?: string }) {
  const update = (index: number, patch: Partial<DraftItem>) => onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[1fr_52px_76px_24px] gap-1 text-[11px] text-fg-3">
        <span>Item</span>
        <span>Qty</span>
        <span>{priceLabel}</span>
        <span />
      </div>
      {items.map((item, index) => (
        <div key={index} className="grid grid-cols-[1fr_52px_76px_24px] items-center gap-1">
          <div className="relative min-w-0">
            <Input aria-label={`Item ${index + 1} name`} value={item.name} onChange={(e) => update(index, { name: e.target.value, productId: null, status: "new" })} className="pr-10" />
            <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2">
              {item.status === "matched" ? <Tag tone="green">{item.byPack && item.packUnit ? item.packUnit : "✓"}</Tag> : <Tag tone="gray">new</Tag>}
            </span>
          </div>
          <Input aria-label={`Item ${index + 1} quantity`} type="number" inputMode="decimal" min="0" step="any" value={item.qty} onChange={(e) => update(index, { qty: num(e.target.value) })} />
          <Input
            aria-label={`Item ${index + 1} price`}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={Math.round(item.unitPrice * 100) / 100}
            onChange={(e) => update(index, { unitPrice: num(e.target.value) })}
          />
          <button type="button" aria-label="Remove item" className="flex size-6 items-center justify-center rounded text-fg-3 hover:bg-hover hover:text-danger" onClick={() => onChange(items.filter((_, i) => i !== index))}>
            <IconTrash size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="mt-0.5 flex h-7 items-center gap-1 self-start rounded px-1.5 text-[12px] text-fg-2 hover:bg-hover"
        onClick={() => onChange([...items, { productId: null, name: "", qty: 1, unitPrice: 0, discount: 0, status: "new", stock: null, unit: null }])}
      >
        <IconPlus size={14} /> Add item
      </button>
    </div>
  );
}

export function DraftCard({ initial, fileId, warnings, onDone }: { initial: Draft; fileId: number | null; warnings: string[]; onDone?: (href: string | null) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(initial);
  // A fully paid draft keeps following the total while items are edited (like the New sale form).
  const [paidFollowsTotal, setPaidFollowsTotal] = useState(() => {
    if (initial.type !== "sale" && initial.type !== "purchase") return false;
    const lines = initial.type === "sale" ? initial.items.map((i) => Math.round(i.qty * i.unitPrice * 100) - Math.round(i.discount * 100)) : initial.items.map((i) => Math.round(i.qty * i.unitCost * 100));
    const totalPaisa = lines.reduce((a, b) => a + b, 0) - (initial.type === "sale" ? Math.round(initial.discount * 100) : 0);
    return Math.abs(Math.round(initial.paid * 100) - totalPaisa) <= 1;
  });
  const [state, setState] = useState<"editing" | "saved" | "discarded">("editing");
  const [savedHref, setSavedHref] = useState<string | null>(null);
  const { run, pending, error } = useAction();

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }) as Draft);

  if (state === "discarded") {
    return <div className="rounded-lg border border-dashed border-line-2 px-3 py-2 text-[12px] text-fg-3">Discarded</div>;
  }
  if (state === "saved") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-line-2 bg-success-soft px-3 py-2 text-[13px] text-success" data-testid="draft-card">
        <IconCheck size={16} />
        <span className="flex-1">{t("{what} saved", { what: t(TITLES[draft.type]) })}</span>
        {savedHref ? (
          <Link href={savedHref} className="font-medium underline-offset-2 hover:underline">
            {t("Open")}
          </Link>
        ) : null}
      </div>
    );
  }

  let total = 0;
  let body: React.ReactNode = null;
  if (draft.type === "sale" || draft.type === "quotation") {
    // Per-line paisa rounding, matching the server.
    const subtotal = draft.items.reduce((s, i) => s + Math.round(i.qty * i.unitPrice * 100) - Math.round(i.discount * 100), 0) / 100;
    total = Math.max(0, Math.round((subtotal - draft.discount) * 100) / 100);
    body = (
      <>
        <Row label="Customer">
          <CustomerField value={draft.customer} onChange={(customer) => set({ customer })} allowNone />
        </Row>
        <ItemsEditor items={draft.items} onChange={(items) => set({ items })} />
        <Row label="Discount">
          <Input aria-label="Bill discount" type="number" min="0" step="any" value={draft.discount} onChange={(e) => set({ discount: num(e.target.value) })} />
        </Row>
        <div className="flex items-center justify-between border-t border-line px-0.5 pt-2">
          <span className="text-fg-2">{t("Total")}</span>
          <span className="tabular text-[15px] font-semibold">{formatMoney(toPaisa(total))}</span>
        </div>
        {draft.type === "sale" ? (
          <>
            <Row label="Paid now">
              <div className="flex gap-1.5">
                <Input aria-label="Paid now" type="number" min="0" step="any" value={paidFollowsTotal ? total : draft.paid} onChange={(e) => (setPaidFollowsTotal(false), set({ paid: num(e.target.value) }))} />
                <MethodSelect value={draft.method} onChange={(method) => set({ method })} />
              </div>
            </Row>
            <div className="flex gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setPaidFollowsTotal(true)}>
                {t("Fully paid")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => (setPaidFollowsTotal(false), set({ paid: 0 }))}>
                {t("All udhaaro")}
              </Button>
            </div>
            {!paidFollowsTotal && total - draft.paid > 0.004 ? (
              <div className="flex items-center justify-between rounded-md bg-warning-soft px-2 py-1.5 text-warning">
                <span>{t("Udhaaro (remaining)")}</span>
                <span className="tabular font-semibold">{formatMoney(toPaisa(total - draft.paid))}</span>
              </div>
            ) : null}
          </>
        ) : null}
      </>
    );
  } else if (draft.type === "payment") {
    body = (
      <>
        <Row label="From">
          <CustomerField value={draft.customer} onChange={(customer) => set({ customer })} allowNone={false} />
        </Row>
        <Row label="Amount">
          <div className="flex gap-1.5">
            <Input aria-label="Amount" type="number" min="0" step="any" value={draft.amount} onChange={(e) => set({ amount: num(e.target.value) })} />
            <MethodSelect value={draft.method} onChange={(method) => set({ method })} />
          </div>
        </Row>
        {draft.customer?.balance !== null && draft.customer?.balance !== undefined && draft.customer.id ? (
          <div className="flex items-center justify-between rounded-md bg-hover px-2 py-1.5">
            <span className="text-fg-2">{t("Balance after this")}</span>
            <span className="tabular font-semibold">{formatMoney(toPaisa(draft.customer.balance - draft.amount))}</span>
          </div>
        ) : null}
      </>
    );
  } else if (draft.type === "expense") {
    body = (
      <>
        <Row label="Category">
          <Input aria-label="Category" list="expense-categories" value={draft.category} onChange={(e) => set({ category: e.target.value })} />
          <datalist id="expense-categories">
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Row>
        <Row label="Amount">
          <div className="flex gap-1.5">
            <Input aria-label="Amount" type="number" min="0" step="any" value={draft.amount} onChange={(e) => set({ amount: num(e.target.value) })} />
            <MethodSelect value={draft.method} onChange={(method) => set({ method })} />
          </div>
        </Row>
      </>
    );
  } else if (draft.type === "purchase") {
    const items: DraftItem[] = draft.items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, unitPrice: i.unitCost, discount: 0, status: i.status, stock: null, unit: null, byPack: i.byPack, packUnit: i.packUnit }));
    total = draft.items.reduce((s, i) => s + i.qty * i.unitCost, 0);
    body = (
      <>
        <Row label="Supplier">
          <Input aria-label="Supplier" placeholder="Supplier name" value={draft.supplierName ?? ""} onChange={(e) => set({ supplierName: e.target.value || null })} />
        </Row>
        <ItemsEditor
          items={items}
          priceLabel="Cost"
          onChange={(next) => set({ items: next.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, unitCost: i.unitPrice, status: i.status, byPack: i.status === "matched" ? i.byPack : false, packUnit: i.packUnit })) })}
        />
        <div className="flex items-center justify-between border-t border-line px-0.5 pt-2">
          <span className="text-fg-2">Total</span>
          <span className="tabular text-[15px] font-semibold">{formatMoney(toPaisa(total))}</span>
        </div>
        <Row label="Paid">
          <Input aria-label="Paid to supplier" type="number" min="0" step="any" value={paidFollowsTotal ? total : draft.paid} onChange={(e) => (setPaidFollowsTotal(false), set({ paid: num(e.target.value) }))} />
        </Row>
      </>
    );
  } else if (draft.type === "supplier_payment") {
    body = (
      <>
        <Row label="Paid to">
          <SupplierField value={draft.supplier} onChange={(supplier) => set({ supplier })} />
        </Row>
        <Row label="Amount">
          <div className="flex gap-1.5">
            <Input aria-label="Amount" type="number" min="0" step="any" value={draft.amount} onChange={(e) => set({ amount: num(e.target.value) })} />
            <MethodSelect value={draft.method} onChange={(method) => set({ method })} />
          </div>
        </Row>
        {draft.supplier?.id && draft.supplier.balance !== null ? (
          <div className="flex items-center justify-between rounded-md bg-hover px-2 py-1.5">
            <span className="text-fg-2">{t("Still to pay after this")}</span>
            <span className="tabular font-semibold">{formatMoney(toPaisa(draft.supplier.balance - draft.amount))}</span>
          </div>
        ) : null}
      </>
    );
  } else if (draft.type === "opening_balances") {
    total = draft.entries.reduce((sum, e) => sum + e.amount, 0);
    const updateEntry = (index: number, patch: Partial<(typeof draft.entries)[number]>) => set({ entries: draft.entries.map((e, i) => (i === index ? { ...e, ...patch } : e)) });
    body = (
      <>
        <p className="text-[12px] text-fg-3">{t("Udhaaro from before Khata. It goes on each customer's khata but is not counted as today's sales.")}</p>
        <div className="flex flex-col gap-2">
          {draft.entries.map((entry, index) => (
            <div key={index} className="flex flex-col gap-1 rounded-md border border-line p-2" data-testid="opening-entry">
              <div className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1">
                  <CustomerField value={entry.customer} onChange={(customer) => customer && updateEntry(index, { customer })} allowNone={false} />
                </div>
                <Input aria-label={`Old udhaaro ${index + 1}`} type="number" min="0" step="any" value={entry.amount} onChange={(e) => updateEntry(index, { amount: num(e.target.value) })} className="w-24" />
                <button type="button" aria-label="Remove line" className="flex size-8 shrink-0 items-center justify-center rounded text-fg-3 hover:bg-hover hover:text-danger" onClick={() => set({ entries: draft.entries.filter((_, i) => i !== index) })}>
                  <IconTrash size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="flex h-7 items-center gap-1 self-start rounded px-1.5 text-[12px] text-fg-2 hover:bg-hover"
          onClick={() => set({ entries: [...draft.entries, { customer: { id: null, name: "", phone: null, balance: null, status: "new", candidates: [] }, amount: 0 }] })}
        >
          <IconPlus size={14} /> {t("Add person")}
        </button>
        <div className="flex items-center justify-between border-t border-line px-0.5 pt-2">
          <span className="text-fg-2">{t("Total old udhaaro")}</span>
          <span className="tabular text-[15px] font-semibold">{formatMoney(toPaisa(total))}</span>
        </div>
      </>
    );
  } else if (draft.type === "customer") {
    body = (
      <>
        <Row label="Name">
          <Input aria-label="Name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </Row>
        <Row label="Phone">
          <Input aria-label="Phone" inputMode="tel" value={draft.phone ?? ""} onChange={(e) => set({ phone: e.target.value || null })} />
        </Row>
      </>
    );
  } else if (draft.type === "product") {
    body = (
      <>
        <Row label="Name">
          <Input aria-label="Name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </Row>
        <Row label="Selling price">
          <Input aria-label="Selling price" type="number" min="0" step="any" value={draft.sellPrice} onChange={(e) => set({ sellPrice: num(e.target.value) })} />
        </Row>
        <Row label="Cost price">
          <Input aria-label="Cost price" type="number" min="0" step="any" value={draft.costPrice} onChange={(e) => set({ costPrice: num(e.target.value) })} />
        </Row>
        <Row label="Stock">
          <div className="flex gap-1.5">
            <Input aria-label="Stock" type="number" step="any" placeholder="Unchanged" value={draft.stock ?? ""} onChange={(e) => set({ stock: e.target.value === "" ? null : num(e.target.value) })} />
            <Input aria-label="Unit" value={draft.unit} onChange={(e) => set({ unit: e.target.value })} className="w-20" />
          </div>
        </Row>
      </>
    );
  }

  const dated = "date" in draft;
  const needsCustomerChoice =
    ("customer" in draft && draft.customer?.status === "ambiguous" && !draft.customer.id) ||
    (draft.type === "opening_balances" && draft.entries.some((e) => e.customer.status === "ambiguous" && !e.customer.id)) ||
    (draft.type === "supplier_payment" && !draft.supplier?.id);

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-line-2 bg-bg p-3" data-testid="draft-card">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{t(TITLES[draft.type])}</span>
        {dated ? (
          <input
            type="date"
            aria-label="Date"
            value={(draft as { date: string }).date}
            onChange={(e) => set({ date: e.target.value } as Partial<Draft>)}
            className="h-6 rounded border border-transparent bg-transparent px-1 text-[12px] text-fg-3 hover:border-line-2"
          />
        ) : null}
      </div>
      {warnings.length ? (
        <div className="flex flex-col gap-1 rounded-md bg-warning-soft px-2 py-1.5 text-[12px] text-warning">
          {warnings.map((w) => (
            <span key={w} className="flex items-start gap-1">
              <IconAlertTriangle size={13} className="mt-px shrink-0" />
              {w}
            </span>
          ))}
        </div>
      ) : null}
      {body}
      {"note" in draft ? (
        <Input aria-label="Note" placeholder={t("Note (optional)")} value={draft.note ?? ""} onChange={(e) => set({ note: e.target.value || null } as Partial<Draft>)} />
      ) : null}
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          variant="primary"
          className={cx("flex-1")}
          disabled={pending || needsCustomerChoice}
          title={needsCustomerChoice ? t("Choose the customer first") : undefined}
          onClick={() =>
            run(() => commitDraftAction(paidFollowsTotal && "paid" in draft ? { ...draft, paid: total } : draft, fileId), {
              navigate: false,
              onSuccess: (result) => {
                setSavedHref(result.href ?? null);
                setState("saved");
                onDone?.(result.href ?? null);
              },
            })
          }
        >
          <IconCheck size={15} />
          {pending ? t("Saving…") : t("Save")}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setState("discarded")}>
          {t("Discard")}
        </Button>
      </div>
    </div>
  );
}
