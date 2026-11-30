"use client";

import { IconCash, IconEdit, IconPlus, IconRepeat, IconTruck } from "@tabler/icons-react";
import { useState } from "react";
import {
  addFestivalAction,
  addRecurringAction,
  archiveSupplierAction,
  billRecurringAction,
  closeCashAction,
  createSupplierAction,
  deleteFestivalAction,
  openingBalanceAction,
  paySupplierAction,
  stopRecurringAction,
  supplierPaymentAction,
  updateSupplierAction,
} from "@/app/actions";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/constants";
import { formatMoney, todayISO, toPaisa, toRupees } from "@/lib/format";
import { useT } from "../i18n";
import { FormActions, ModalButton } from "../modal";
import { useAction } from "../use-action";
import { Button, Field, Input, Select, Textarea } from "../ui";
import { Combobox } from "./bill-form";

const formData = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;

export function MethodSelectField({ name = "method", defaultValue = "cash", label }: { name?: string; defaultValue?: string; label?: string }) {
  const t = useT();
  return (
    <Field label={label ?? t("Paid by")}>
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

// ---------- suppliers ----------

export type SupplierValues = { id?: number; name?: string; phone?: string | null; address?: string | null; notes?: string | null };

export function SupplierForm({ initial, onDone }: { initial?: SupplierValues; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        const input = { name: d.name, phone: d.phone, address: d.address, notes: d.notes };
        // A create navigates to the new supplier, which unmounts this modal; closing it first would cancel that.
        run(() => (initial?.id ? updateSupplierAction(initial.id, input) : createSupplierAction({ ...input, openingDue: Number(d.openingDue) || 0 })), {
          onSuccess: initial?.id ? onDone : undefined,
          navigate: !initial?.id,
        });
      }}
    >
      <Field label={t("Supplier name")}>
        <Input name="name" required defaultValue={initial?.name ?? ""} placeholder={t("Wholesaler or company")} />
      </Field>
      <Field label={t("Mobile number")}>
        <Input name="phone" inputMode="tel" defaultValue={initial?.phone ?? ""} placeholder="98XXXXXXXX" />
      </Field>
      <Field label={t("Address")}>
        <Input name="address" defaultValue={initial?.address ?? ""} />
      </Field>
      {!initial?.id ? (
        <Field label={t("Old dues (Rs)")} hint={t("What you already owe them from before. Leave empty if nothing.")}>
          <Input name="openingDue" type="number" inputMode="decimal" min="0" step="any" placeholder="0" />
        </Field>
      ) : null}
      <Field label={t("Notes")}>
        <Textarea name="notes" defaultValue={initial?.notes ?? ""} />
      </Field>
      <FormActions pending={pending} submitLabel={initial?.id ? t("Save") : t("Add supplier")} onCancel={onDone} />
    </form>
  );
}

export function NewSupplierButton() {
  const t = useT();
  return (
    <ModalButton label={t("New supplier")} title={t("New supplier")} icon={<IconTruck size={15} />}>
      {(close) => <SupplierForm onDone={close} />}
    </ModalButton>
  );
}

export function EditSupplierButton({ supplier }: { supplier: SupplierValues }) {
  const t = useT();
  return (
    <ModalButton label={t("Edit")} title={t("Edit supplier")} icon={<IconEdit size={15} />}>
      {(close) => <SupplierForm initial={supplier} onDone={close} />}
    </ModalButton>
  );
}

export function SupplierPaymentForm({ supplierId, balance, onDone }: { supplierId: number; balance: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  const [amount, setAmount] = useState(balance > 0 ? String(toRupees(balance)) : "");
  const after = balance - toPaisa(Number(amount) || 0);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => supplierPaymentAction({ supplierId, amount: Number(d.amount), method: d.method, date: d.date, note: d.note }), { onSuccess: onDone });
      }}
    >
      <Field label={t("Amount paid (Rs)")} hint={t("You owe {amount} now", { amount: formatMoney(balance) })}>
        <Input name="amount" type="number" inputMode="decimal" min="0.01" max={toRupees(balance)} step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <MethodSelectField />
        <Field label={t("Date")}>
          <Input name="date" type="date" defaultValue={todayISO()} max={todayISO()} />
        </Field>
      </div>
      <Field label={t("Note")}>
        <Input name="note" placeholder={t("Cheque no, transaction ID…")} />
      </Field>
      <div className="flex justify-between rounded-md bg-hover px-3 py-2">
        <span className="text-fg-2">{t("Still to pay after this")}</span>
        <span className="tabular font-semibold">{formatMoney(Math.max(0, after))}</span>
      </div>
      <FormActions pending={pending} submitLabel={t("Save payment")} onCancel={onDone} />
    </form>
  );
}

export function PaySupplierButton({ supplierId, balance, size }: { supplierId: number; balance: number; size?: "sm" | "md" }) {
  const t = useT();
  return (
    <ModalButton label={t("Pay supplier")} title={t("Pay supplier")} icon={<IconCash size={15} />} variant="primary" size={size}>
      {(close) => <SupplierPaymentForm supplierId={supplierId} balance={balance} onDone={close} />}
    </ModalButton>
  );
}

export function PurchasePayButton({ purchaseId, due }: { purchaseId: number; due: number }) {
  const t = useT();
  return (
    <ModalButton label={t("Pay")} title={t("Pay for this purchase")} size="sm">
      {(close) => <PurchasePayForm purchaseId={purchaseId} due={due} onDone={close} />}
    </ModalButton>
  );
}

function PurchasePayForm({ purchaseId, due, onDone }: { purchaseId: number; due: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => paySupplierAction(purchaseId, Number(d.amount), d.method), { onSuccess: onDone });
      }}
    >
      <Field label={t("Amount (Rs)")} hint={t("Left to pay: {amount}", { amount: formatMoney(due) })}>
        <Input name="amount" type="number" inputMode="decimal" min="0.01" max={toRupees(due)} step="any" required defaultValue={toRupees(due)} />
      </Field>
      <MethodSelectField />
      <FormActions pending={pending} submitLabel={t("Save payment")} onCancel={onDone} />
    </form>
  );
}

export function ArchiveSupplierButton({ id }: { id: number }) {
  const t = useT();
  const { run, pending } = useAction();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button variant="danger" onClick={() => setAsking(true)}>
        {t("Remove")}
      </Button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-[12px] text-fg-2">{t("Remove supplier?")}</span>
      <Button variant="danger" disabled={pending} onClick={() => run(() => archiveSupplierAction(id))}>
        {t("Yes")}
      </Button>
      <Button variant="ghost" onClick={() => setAsking(false)}>
        {t("No")}
      </Button>
    </span>
  );
}

// ---------- old udhaaro ----------

export function OpeningBalanceButton({ customerId }: { customerId: number }) {
  const t = useT();
  return (
    <ModalButton label={t("Old udhaaro")} title={t("Add old udhaaro")} icon={<IconPlus size={15} />}>
      {(close) => <OpeningBalanceForm customerId={customerId} onDone={close} />}
    </ModalButton>
  );
}

function OpeningBalanceForm({ customerId, onDone }: { customerId: number; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => openingBalanceAction({ customerId, amount: Number(d.amount), date: d.date, note: d.note }), { onSuccess: onDone });
      }}
    >
      <p className="text-fg-2">{t("Money they owed you before you started using Khata, from your notebook. It is added to their khata but not counted as a sale.")}</p>
      <Field label={t("Amount (Rs)")}>
        <Input name="amount" type="number" inputMode="decimal" min="0.01" step="any" required />
      </Field>
      <Field label={t("Date in notebook")}>
        <Input name="date" type="date" defaultValue={todayISO()} max={todayISO()} />
      </Field>
      <Field label={t("Note")}>
        <Input name="note" placeholder={t("Page no. in notebook…")} />
      </Field>
      <FormActions pending={pending} submitLabel={t("Add to khata")} onCancel={onDone} />
    </form>
  );
}

// ---------- regular customers ----------

type RecurringProduct = { id: number; name: string; sell_price: number; unit: string };

export function AddRecurringButton({ customerId, products }: { customerId: number; products: RecurringProduct[] }) {
  const t = useT();
  return (
    <ModalButton label={t("Regular item")} title={t("Takes regularly")} icon={<IconRepeat size={15} />} size="sm">
      {(close) => <RecurringForm customerId={customerId} products={products} onDone={close} />}
    </ModalButton>
  );
}

function RecurringForm({ customerId, products, onDone }: { customerId: number; products: RecurringProduct[]; onDone: () => void }) {
  const t = useT();
  const { run, pending } = useAction();
  const [name, setName] = useState("");
  const [productId, setProductId] = useState<number | null>(null);
  const [price, setPrice] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(
          () =>
            addRecurringAction({
              customerId,
              productId,
              name,
              qty: Number(d.qty),
              unitPrice: Number(price),
              frequency: d.frequency === "monthly" ? "monthly" : "daily",
              startDate: d.startDate,
            }),
          { onSuccess: onDone },
        );
      }}
    >
      <p className="text-fg-2">{t("For milk, newspaper or anything they take on a schedule. Make one udhaaro bill for all of it when you want.")}</p>
      <Field label={t("Item")}>
        <Combobox
          label={t("Item")}
          value={name}
          placeholder={t("Milk, newspaper…")}
          options={products.filter((p) => !name.trim() || p.name.toLowerCase().includes(name.toLowerCase()))}
          onText={(text) => {
            setName(text);
            setProductId(null);
          }}
          onPick={(p) => {
            setName(p.name);
            setProductId(p.id);
            setPrice(String(toRupees(p.sell_price)));
          }}
          render={(p) => ({ key: p.id, title: p.name, hint: formatMoney(p.sell_price) })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Quantity each time")}>
          <Input name="qty" type="number" inputMode="decimal" min="0.01" step="any" required defaultValue="1" />
        </Field>
        <Field label={t("Rate (Rs)")}>
          <Input type="number" inputMode="decimal" min="0" step="any" required value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("How often")}>
          <Select name="frequency" defaultValue="daily">
            <option value="daily">{t("Every day")}</option>
            <option value="monthly">{t("Every month")}</option>
          </Select>
        </Field>
        <Field label={t("Starting from")}>
          <Input name="startDate" type="date" defaultValue={todayISO()} />
        </Field>
      </div>
      <FormActions pending={pending} submitLabel={t("Save")} onCancel={onDone} />
    </form>
  );
}

export function BillRecurringButton({ id, label }: { id: number; label: string }) {
  const { run, pending } = useAction();
  return (
    <Button size="sm" variant="primary" disabled={pending} onClick={() => run(() => billRecurringAction(id))}>
      {label}
    </Button>
  );
}

export function StopRecurringButton({ id }: { id: number }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => stopRecurringAction(id))}>
      {t("Stop")}
    </Button>
  );
}

// ---------- galla ----------

export function CashCloseForm({ date, expected, openingKnown, closed }: { date: string; expected: number; openingKnown: boolean; closed: { counted: number; taken_out: number; note: string | null } | null }) {
  const t = useT();
  const { run, pending } = useAction();
  const [counted, setCounted] = useState(closed ? String(toRupees(closed.counted)) : "");
  const [opening, setOpening] = useState("");
  // Before the first count the app can't know what was in the drawer, so the owner tells it.
  const expectedNow = expected + (openingKnown ? 0 : toPaisa(Number(opening) || 0));
  const difference = counted === "" ? null : toPaisa(Number(counted) || 0) - expectedNow;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const d = formData(e.currentTarget);
        run(() => closeCashAction({ date, counted: Number(d.counted), takenOut: Number(d.takenOut) || 0, opening: openingKnown ? null : Number(d.opening) || 0, note: d.note }));
      }}
    >
      {!openingKnown ? (
        <Field label={t("Cash in galla when the day started (Rs)")} hint={t("Only needed the first time. After this, yesterday's count is used.")}>
          <Input name="opening" type="number" inputMode="decimal" min="0" step="any" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" />
        </Field>
      ) : null}
      <Field label={t("Cash you counted now (Rs)")}>
        <Input name="counted" type="number" inputMode="decimal" min="0" step="any" required value={counted} onChange={(e) => setCounted(e.target.value)} className="h-10 text-[16px]" />
      </Field>
      {difference !== null ? (
        <div
          data-testid="galla-difference"
          className={`flex justify-between rounded-md px-3 py-2 font-semibold ${difference === 0 ? "bg-success-soft text-success" : difference > 0 ? "bg-accent-soft text-accent" : "bg-danger-soft text-danger"}`}
        >
          <span>{difference === 0 ? t("Matches") : difference > 0 ? t("Extra cash") : t("Cash short")}</span>
          <span className="tabular">{formatMoney(Math.abs(difference))}</span>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Taken out (Rs)")} hint={t("Home or bank. Tomorrow starts with the rest.")}>
          <Input name="takenOut" type="number" inputMode="decimal" min="0" step="any" defaultValue={closed ? toRupees(closed.taken_out) : ""} placeholder="0" />
        </Field>
        <Field label={t("Note")}>
          <Input name="note" defaultValue={closed?.note ?? ""} />
        </Field>
      </div>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? t("Saving…") : closed ? t("Update count") : t("Close galla")}
      </Button>
    </form>
  );
}

// ---------- festivals ----------

export function FestivalForm() {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const d = formData(form);
        run(() => addFestivalAction({ name: d.name, date: d.date }), { onSuccess: () => form.reset() });
      }}
    >
      <Field label={t("Festival")} className="min-w-40 flex-1">
        <Input name="name" required placeholder={t("Dashain 2028")} />
      </Field>
      <Field label={t("Date")}>
        <Input name="date" type="date" required />
      </Field>
      <Button type="submit" disabled={pending}>
        <IconPlus size={14} /> {t("Add")}
      </Button>
    </form>
  );
}

export function DeleteFestivalButton({ id }: { id: number }) {
  const t = useT();
  const { run, pending } = useAction();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => deleteFestivalAction(id))}>
      {t("Remove")}
    </Button>
  );
}
