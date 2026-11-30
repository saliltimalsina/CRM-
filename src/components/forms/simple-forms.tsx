"use client";

import { useState } from "react";
import {
  addStaffAction,
  archiveCustomerAction,
  archiveProductAction,
  cancelQuotationAction,
  changePasswordAction,
  convertQuotationAction,
  createCustomerAction,
  createExpenseAction,
  createProductAction,
  customerPaymentAction,
  deleteExpenseAction,
  resetPasswordAction,
  returnAction,
  salePaymentAction,
  setUserActiveAction,
  updateCustomerAction,
  updateProductAction,
  voidSaleAction,
} from "@/app/actions";
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/constants";
import { formatMoney, formatQty, todayISO, toRupees } from "@/lib/format";
import { useT } from "../i18n";
import { FormActions } from "../modal";
import { useAction } from "../use-action";
import { Button, Field, Input, Select, Textarea } from "../ui";

const formData = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;

function MethodField({ name = "method", defaultValue = "cash" }: { name?: string; defaultValue?: string }) {
  const t = useT();
  return (
    <Field label={t("Paid by")}>
      <Select name={name} defaultValue={defaultValue}>
        {PAYMENT_METHODS.map((m) => (
          <option key={m} value={m}>
            {PAYMENT_METHOD_LABELS[m]}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export type CustomerValues = { id?: number; name?: string; phone?: string | null; address?: string | null; notes?: string | null; promise_date?: string | null };

export function CustomerForm({ initial, onDone }: { initial?: CustomerValues; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        const input = { name: d.name, phone: d.phone, address: d.address, notes: d.notes, promiseDate: d.promiseDate };
        // A create navigates to the new record, which unmounts the modal; closing it here would cancel that navigation.
        run(() => (initial?.id ? updateCustomerAction(initial.id, input) : createCustomerAction({ ...input, openingBalance: Number(d.openingBalance) || 0 })), {
          onSuccess: initial?.id ? onDone : undefined,
          navigate: !initial?.id,
        });
      }}
    >
      <Field label={t("Name")}>
        <Input name="name" required defaultValue={initial?.name ?? ""} placeholder={t("Customer name")} />
      </Field>
      <Field label={t("Mobile number")}>
        <Input name="phone" inputMode="tel" defaultValue={initial?.phone ?? ""} placeholder="98XXXXXXXX" />
      </Field>
      <Field label={t("Address")}>
        <Input name="address" defaultValue={initial?.address ?? ""} />
      </Field>
      {!initial?.id ? (
        <Field label={t("Old udhaaro (Rs)")} hint={t("What they already owe from your notebook. Leave empty if nothing.")}>
          <Input name="openingBalance" type="number" inputMode="decimal" min="0" step="any" placeholder="0" />
        </Field>
      ) : null}
      {initial?.id ? (
        <Field label={t("Promised to pay by")} hint={t("Shows as late on the dashboard after this date")}>
          <Input name="promiseDate" type="date" defaultValue={initial?.promise_date ?? ""} />
        </Field>
      ) : null}
      <Field label={t("Notes")} hint={t("Sizes, preferences, special instructions…")}>
        <Textarea name="notes" defaultValue={initial?.notes ?? ""} />
      </Field>
      <FormActions pending={pending} submitLabel={initial?.id ? t("Save") : t("Add customer")} onCancel={onDone} />
    </form>
  );
}

export function CustomerPaymentForm({ customerId, balance, onDone }: { customerId: number; balance: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  const [amount, setAmount] = useState(balance > 0 ? String(toRupees(balance)) : "");
  const after = balance - Math.round((Number(amount) || 0) * 100);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => customerPaymentAction({ customerId, amount: Number(d.amount), method: d.method, date: d.date, note: d.note }), { onSuccess: onDone });
      }}
    >
      <Field label={t("Amount received (Rs)")} hint={balance > 0 ? `Owes ${formatMoney(balance)} now` : "Owes nothing now. This will be kept as advance."}>
        <Input name="amount" type="number" inputMode="decimal" min="0.01" step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <MethodField />
        <Field label={t("Date")}>
          <Input name="date" type="date" defaultValue={todayISO()} />
        </Field>
      </div>
      <Field label={t("Note")}>
        <Input name="note" placeholder={t("Transaction ID, cheque no…")} />
      </Field>
      <div className="flex justify-between rounded-md bg-hover px-3 py-2">
        <span className="text-fg-2">{after < 0 ? "Advance after this" : "Remaining after this"}</span>
        <span className="tabular font-semibold">{formatMoney(Math.abs(after))}</span>
      </div>
      <FormActions pending={pending} submitLabel={t("Save payment")} onCancel={onDone} />
    </form>
  );
}

export function SalePaymentForm({ saleId, due, onDone }: { saleId: number; due: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => salePaymentAction({ saleId, amount: Number(d.amount), method: d.method, date: d.date, note: d.note }), { onSuccess: onDone });
      }}
    >
      <Field label={t("Amount (Rs)")} hint={`Remaining on this bill: ${formatMoney(due)}`}>
        <Input name="amount" type="number" inputMode="decimal" min="0.01" max={toRupees(due)} step="any" required defaultValue={toRupees(due)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <MethodField />
        <Field label={t("Date")}>
          <Input name="date" type="date" defaultValue={todayISO()} />
        </Field>
      </div>
      <Field label={t("Note")}>
        <Input name="note" />
      </Field>
      <FormActions pending={pending} submitLabel={t("Save payment")} onCancel={onDone} />
    </form>
  );
}

export function ReturnForm({ saleId, items, canRefund, walkIn = false, onDone }: { saleId: number; items: { id: number; name: string; qty: number; returned_qty: number }[]; canRefund: boolean; walkIn?: boolean; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  const [qty, setQty] = useState<Record<number, string>>({});
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(
          () =>
            returnAction({
              saleId,
              items: items.map((i) => ({ saleItemId: i.id, qty: Number(qty[i.id]) || 0 })).filter((i) => i.qty > 0),
              reason: d.reason,
              refund: walkIn || d.refund === "on",
              method: d.method,
            }),
          { onSuccess: onDone },
        );
      }}
    >
      <div className="flex flex-col gap-2">
        {items.map((item) => {
          const left = item.qty - item.returned_qty;
          return (
            <div key={item.id} className="flex items-center gap-2">
              <span className="flex-1 truncate">
                {item.name} <span className="text-fg-3">({formatQty(left)} can return)</span>
              </span>
              <Input aria-label={`Return quantity for ${item.name}`} className="w-20" type="number" min="0" max={left} step="any" disabled={left <= 0} value={qty[item.id] ?? ""} onChange={(e) => setQty({ ...qty, [item.id]: e.target.value })} placeholder="0" />
            </div>
          );
        })}
      </div>
      <Field label={t("Reason")}>
        <Input name="reason" placeholder={t("Wrong size, damaged…")} />
      </Field>
      {canRefund ? (
        <div className="flex items-end gap-3">
          {walkIn ? (
            <span className="flex h-8 items-center text-fg-2">Money is given back (walk-in customer)</span>
          ) : (
            <label className="flex h-8 items-center gap-2">
              <input type="checkbox" name="refund" defaultChecked className="size-4 accent-[var(--accent)]" />
              Give money back now
            </label>
          )}
          <div className="flex-1">
            <MethodField />
          </div>
        </div>
      ) : null}
      <p className="text-[12px] text-fg-3">Stock goes back automatically. If the bill was unpaid, the amount comes off the customer&apos;s udhaaro.</p>
      <FormActions pending={pending} submitLabel={t("Save return")} onCancel={onDone} />
    </form>
  );
}

export function VoidSaleForm({ saleId, onDone }: { saleId: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => voidSaleAction(saleId, formData(e.currentTarget).reason), { onSuccess: onDone });
      }}
    >
      <p className="text-fg-2">The bill stays in history as cancelled. Stock goes back, and any money paid is kept as the customer&apos;s advance.</p>
      <Field label={t("Reason")}>
        <Input name="reason" placeholder={t("Entered by mistake…")} />
      </Field>
      <FormActions pending={pending} submitLabel={t("Cancel this bill")} onCancel={onDone} danger />
    </form>
  );
}

export type ProductValues = { id?: number; name?: string; aliases?: string; unit?: string; sell_price?: number; cost_price?: number; stock?: number; low_stock_at?: number | null; pack_unit?: string | null; pack_size?: number | null };

export function ProductForm({ initial, onDone, showCost = true }: { initial?: ProductValues; onDone: () => void; showCost?: boolean }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        const input = {
          name: d.name,
          aliases: d.aliases,
          unit: d.unit,
          sellPrice: Number(d.sellPrice),
          costPrice: d.costPrice !== undefined ? Number(d.costPrice) : undefined,
          // Send stock only if it was edited, so sales made while this form was open aren't overwritten.
          stock: initial?.id && d.stock === String(initial.stock ?? 0) ? null : Number(d.stock),
          lowStockAt: d.lowStockAt === "" ? null : Number(d.lowStockAt),
          packUnit: d.packUnit?.trim() || null,
          packSize: d.packUnit?.trim() ? Number(d.packSize) : null,
        };
        run(() => (initial?.id ? updateProductAction(initial.id, input) : createProductAction(input)), { onSuccess: initial?.id ? onDone : undefined, navigate: !initial?.id });
      }}
    >
      <Field label={t("Product name")}>
        <Input name="name" required defaultValue={initial?.name ?? ""} placeholder={t("e.g. Cotton shirt")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Selling price (Rs)")}>
          <Input name="sellPrice" type="number" min="0" step="any" required defaultValue={initial?.sell_price !== undefined ? toRupees(initial.sell_price) : ""} />
        </Field>
        {showCost ? (
          <Field label={t("Cost price (Rs)")} hint={t("Only owners see this")}>
            <Input name="costPrice" type="number" min="0" step="any" defaultValue={initial?.cost_price !== undefined ? toRupees(initial.cost_price) : ""} />
          </Field>
        ) : null}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t("In stock")}>
          <Input name="stock" type="number" step="any" defaultValue={initial?.stock ?? 0} />
        </Field>
        <Field label={t("Unit")}>
          <Input name="unit" defaultValue={initial?.unit ?? "pcs"} list="units" />
        </Field>
        <Field label={t("Alert below")}>
          <Input name="lowStockAt" type="number" min="0" step="any" defaultValue={initial?.low_stock_at ?? ""} placeholder={t("Default")} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Also sold by the pack")} hint={t("e.g. carton, box, dozen. Leave empty if not.")}>
          <Input name="packUnit" defaultValue={initial?.pack_unit ?? ""} list="pack-units" placeholder={t("carton")} />
        </Field>
        <Field label={t("Pieces in one pack")}>
          <Input name="packSize" type="number" min="2" step="any" defaultValue={initial?.pack_size ?? ""} placeholder="12" />
        </Field>
      </div>
      <datalist id="pack-units">
        {["carton", "box", "dozen", "packet", "bora", "crate"].map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <datalist id="units">
        {["pcs", "kg", "g", "litre", "ml", "metre", "box", "packet", "dozen", "bora", "set", "pair"].map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <Field label={t("Other names")} hint={t("Comma-separated, helps AI and search: e.g. kamij, shirt")}>
        <Input name="aliases" defaultValue={initial?.aliases ?? ""} />
      </Field>
      <FormActions pending={pending} submitLabel={initial?.id ? t("Save") : t("Add product")} onCancel={onDone} />
    </form>
  );
}

export function ExpenseForm({ categories, onDone }: { categories: string[]; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => createExpenseAction({ category: d.category, amount: Number(d.amount), date: d.date, note: d.note, method: d.method }), { onSuccess: onDone });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Category")}>
          <Input name="category" required list="expense-cats" defaultValue="" placeholder={t("Rent, Electricity…")} />
          <datalist id="expense-cats">
            {(categories.length ? categories : EXPENSE_CATEGORIES).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label={t("Amount (Rs)")}>
          <Input name="amount" type="number" inputMode="decimal" min="0.01" step="any" required />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Date")}>
          <Input name="date" type="date" defaultValue={todayISO()} />
        </Field>
        <MethodField />
      </div>
      <Field label={t("Note")}>
        <Input name="note" />
      </Field>
      <FormActions pending={pending} submitLabel={t("Save expense")} onCancel={onDone} />
    </form>
  );
}

export function ConvertQuotationForm({ id, total, onDone }: { id: number; total: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => convertQuotationAction(id, { paid: Number(d.paid), method: d.method }), { onSuccess: onDone });
      }}
    >
      <p className="text-fg-2">This creates a sale for {formatMoney(total)} and takes the items out of stock.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Paid now (Rs)")} hint={t("0 = all on udhaaro")}>
          <Input name="paid" type="number" min="0" max={toRupees(total)} step="any" defaultValue={toRupees(total)} />
        </Field>
        <MethodField />
      </div>
      <FormActions pending={pending} submitLabel={t("Convert to sale")} onCancel={onDone} />
    </form>
  );
}

export function StaffForm({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => addStaffAction({ name: d.name, phone: d.phone, password: d.password, role: d.role as "owner" | "staff" }), { onSuccess: onDone });
      }}
    >
      <Field label={t("Name")}>
        <Input name="name" required />
      </Field>
      <Field label={t("Mobile number")} hint={t("They log in with this")}>
        <Input name="phone" required inputMode="tel" />
      </Field>
      <Field label={t("Password")} hint={t("At least 6 characters. Share it with them.")}>
        <Input name="password" required minLength={6} />
      </Field>
      <Field label={t("Access")}>
        <Select name="role" defaultValue="staff">
          <option value="staff">Staff: record sales, payments, expenses. Can&apos;t see profit or delete.</option>
          <option value="owner">Owner: everything</option>
        </Select>
      </Field>
      <FormActions pending={pending} submitLabel={t("Add person")} onCancel={onDone} />
    </form>
  );
}

export function ResetPasswordForm({ userId, onDone }: { userId: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => resetPasswordAction(userId, formData(e.currentTarget).next), { onSuccess: onDone });
      }}
    >
      <Field label={t("New password")} hint={t("At least 6 characters. Tell them the new password.")}>
        <Input name="next" required minLength={6} autoComplete="off" />
      </Field>
      <FormActions pending={pending} submitLabel={t("Reset password")} onCancel={onDone} />
    </form>
  );
}

export function PasswordForm({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => changePasswordAction(d.current, d.next), { onSuccess: onDone });
      }}
    >
      <Field label={t("Current password")}>
        <Input name="current" type="password" required autoComplete="current-password" />
      </Field>
      <Field label={t("New password")}>
        <Input name="next" type="password" required minLength={6} autoComplete="new-password" />
      </Field>
      <FormActions pending={pending} submitLabel={t("Change password")} onCancel={onDone} />
    </form>
  );
}

export function DangerAction({
  label,
  question,
  kind,
  id,
  active,
  size = "md",
}: {
  label: string;
  question: string;
  kind: "archiveCustomer" | "archiveProduct" | "deleteExpense" | "cancelQuotation" | "toggleUser";
  id: number;
  active?: boolean;
  size?: "sm" | "md";
}) {
  const t = useT();
  const { run, pending } = useAction();
  const [asking, setAsking] = useState(false);
  const perform = () => {
    const call = {
      archiveCustomer: () => archiveCustomerAction(id),
      archiveProduct: () => archiveProductAction(id),
      deleteExpense: () => deleteExpenseAction(id),
      cancelQuotation: () => cancelQuotationAction(id),
      toggleUser: () => setUserActiveAction(id, !active),
    }[kind];
    setAsking(false);
    run(call);
  };
  if (!asking) {
    return (
      <Button size={size} variant={kind === "toggleUser" ? "secondary" : "danger"} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-[12px] text-fg-2">{question}</span>
      <Button size={size} variant="danger" disabled={pending} onClick={perform}>
        {pending ? "…" : t("Yes")}
      </Button>
      <Button size={size} variant="ghost" onClick={() => setAsking(false)}>
        {t("No")}
      </Button>
    </span>
  );
}
