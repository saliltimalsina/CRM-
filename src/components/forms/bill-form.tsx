"use client";

import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createQuotationAction, createSaleAction } from "@/app/actions";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/constants";
import { addDays, formatMoney, formatQty, todayISO, toPaisa, toRupees } from "@/lib/format";
import { useT } from "../i18n";
import { useAction } from "../use-action";
import { Button, Card, cx, Field, Input, inputClass, Select } from "../ui";

export type PickCustomer = { id: number; name: string; phone: string | null; balance: number };
export type PickProduct = { id: number; name: string; aliases: string; sell_price: number; stock: number; unit: string; pack_unit?: string | null; pack_size?: number | null };

type Line = { key: number; productId: number | null; name: string; qty: string; price: string; discount: string; byPack?: boolean };

let lineKey = 0;
const emptyLine = (): Line => ({ key: lineKey++, productId: null, name: "", qty: "1", price: "", discount: "" });

// An unfinished bill is kept on this device, so a reload or a dropped 3G connection doesn't lose it.
type Saved = {
  customerId: number | null;
  customerText: string;
  newPhone: string;
  lines: Omit<Line, "key">[];
  discount: string;
  paid: string | null;
  method: string;
  dueDate: string;
  note: string;
};
const draftKey = (mode: string) => `khata-unsaved-${mode}`;

function readSaved(mode: string): Saved | null {
  try {
    const raw = localStorage.getItem(draftKey(mode));
    const saved = raw ? (JSON.parse(raw) as Saved) : null;
    return saved && Array.isArray(saved.lines) && saved.lines.some((l) => l.name?.trim()) ? saved : null;
  } catch {
    return null;
  }
}

function clearSaved(mode: string) {
  try {
    localStorage.removeItem(draftKey(mode));
  } catch {}
}
const n = (v: string) => (Number.isFinite(Number.parseFloat(v)) ? Number.parseFloat(v) : 0);

export function Combobox<T>({
  value,
  onText,
  onPick,
  options,
  render,
  placeholder,
  label,
  footer,
}: {
  value: string;
  onText: (text: string) => void;
  onPick: (item: T) => void;
  options: T[];
  render: (item: T) => { key: string | number; title: string; hint?: string };
  placeholder?: string;
  label: string;
  footer?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();
  const shown = options.slice(0, 8);
  return (
    <div className="relative">
      <input
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        className={inputClass}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onBlur={() => (blurTimer.current = setTimeout(() => setOpen(false), 120))}
        onChange={(e) => {
          onText(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && shown[active] && value.trim()) {
            e.preventDefault();
            onPick(shown[active]);
            setOpen(false);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      {open && (shown.length > 0 || footer) ? (
        <div id={listId} role="listbox" className="absolute top-9 right-0 left-0 z-20 overflow-hidden rounded-md border border-line-2 bg-bg p-1 shadow-float" onMouseDown={(e) => e.preventDefault()}>
          {shown.map((item, i) => {
            const r = render(item);
            return (
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                key={r.key}
                onMouseEnter={() => setActive(i)}
                onClick={() => {
                  onPick(item);
                  setOpen(false);
                }}
                className={cx("flex h-8 w-full items-center gap-2 rounded px-2 text-left", i === active && "bg-hover")}
              >
                <span className="flex-1 truncate">{r.title}</span>
                {r.hint ? <span className="text-[12px] text-fg-3">{r.hint}</span> : null}
              </button>
            );
          })}
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export function BillForm({ mode, customers, products, initialCustomerId }: { mode: "sale" | "quotation"; customers: PickCustomer[]; products: PickProduct[]; initialCustomerId?: number | null }) {
  const t = useT();
  const { run, pending, error } = useAction();
  const initialCustomer = customers.find((c) => c.id === initialCustomerId) ?? null;
  const [customer, setCustomer] = useState<PickCustomer | null>(initialCustomer);
  const [customerText, setCustomerText] = useState(initialCustomer?.name ?? "");
  const [newPhone, setNewPhone] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState<string | null>(null);
  const [method, setMethod] = useState("cash");
  const [date, setDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState("");
  const [validUntil, setValidUntil] = useState(addDays(todayISO(), 15));
  const [note, setNote] = useState("");
  const [restored, setRestored] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    const saved = readSaved(mode);
    // Opening "New sale" from a customer page starts that customer's bill, not an old draft for someone else.
    if (saved && (!initialCustomerId || saved.customerId === initialCustomerId)) {
      /* eslint-disable react-hooks/set-state-in-effect -- localStorage is only readable after mount */
      const picked = customers.find((c) => c.id === saved.customerId) ?? null;
      setCustomer(picked);
      setCustomerText(picked?.name ?? saved.customerText ?? "");
      setNewPhone(saved.newPhone ?? "");
      setLines(saved.lines.map((l) => ({ ...l, key: lineKey++ })));
      setDiscount(saved.discount ?? "");
      setPaid(saved.paid ?? null);
      setMethod(saved.method ?? "cash");
      setDueDate(saved.dueDate ?? "");
      setNote(saved.note ?? "");
      setRestored(true);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    loaded.current = true;
    // Runs once on mount; later prop changes must not overwrite what the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    const timer = setTimeout(() => {
      try {
        if (!lines.some((l) => l.name.trim())) return localStorage.removeItem(draftKey(mode));
        const saved: Saved = { customerId: customer?.id ?? null, customerText, newPhone, lines: lines.map((line) => ({ productId: line.productId, name: line.name, qty: line.qty, price: line.price, discount: line.discount, byPack: line.byPack })), discount, paid, method, dueDate, note };
        localStorage.setItem(draftKey(mode), JSON.stringify(saved));
      } catch {}
    }, 300);
    return () => clearTimeout(timer);
  }, [mode, customer, customerText, newPhone, lines, discount, paid, method, dueDate, note]);

  function startOver() {
    clearSaved(mode);
    setCustomer(null);
    setCustomerText("");
    setNewPhone("");
    setLines([emptyLine()]);
    setDiscount("");
    setPaid(null);
    setMethod("cash");
    setDueDate("");
    setNote("");
    setRestored(false);
  }

  const filteredCustomers = useMemo(() => {
    const q = customerText.trim().toLowerCase();
    if (!q || customer) return customers.slice(0, 8);
    return customers.filter((c) => c.name.toLowerCase().includes(q) || c.phone?.includes(q));
  }, [customerText, customers, customer]);

  const subtotal = lines.reduce((s, l) => s + n(l.qty) * n(l.price) - n(l.discount), 0);
  const total = Math.max(0, subtotal - n(discount));
  const paidValue = paid === null ? total : n(paid);
  const due = Math.max(0, total - paidValue);
  const isNewCustomer = !customer && customerText.trim().length > 0;

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function productMatches(text: string) {
    const q = text.trim().toLowerCase();
    if (!q) return products.slice(0, 8);
    return products.filter((p) => p.name.toLowerCase().includes(q) || p.aliases.toLowerCase().includes(q));
  }

  function submit() {
    const items = lines
      .filter((l) => l.name.trim())
      .map((l) => ({ productId: l.productId, name: l.name.trim(), qty: n(l.qty), unitPrice: n(l.price), discount: n(l.discount), byPack: mode === "sale" && !!l.byPack }));
    const common = {
      customerId: customer?.id ?? null,
      newCustomer: isNewCustomer ? { name: customerText.trim(), phone: newPhone.trim() || undefined } : null,
      date,
      items,
      discount: n(discount),
      note,
    };
    if (mode === "sale") {
      // "Fully paid" sends no amount, so the server uses its own exact total (no rupee/paisa rounding mismatch).
      run(() => createSaleAction({ ...common, paid: paid === null ? null : paidValue, method, dueDate: due > 0 ? dueDate : undefined }), { onSuccess: () => clearSaved(mode) });
    } else {
      run(() => createQuotationAction({ ...common, validUntil }), { onSuccess: () => clearSaved(mode) });
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {restored ? (
        <div className="flex items-center justify-between gap-2 rounded-md bg-accent-soft px-3 py-2 text-[12px] text-accent" data-testid="restored-draft">
          <span>{t("Your unfinished bill was kept. Check it and save.")}</span>
          <Button size="sm" variant="ghost" onClick={startOver}>
            {t("Start over")}
          </Button>
        </div>
      ) : null}
      <Card className="flex flex-col gap-3 p-4">
        <div className="grid gap-3 @xl:grid-cols-[1fr_160px]">
          <Field
            label={t("Customer")}
            hint={
              customer
                ? customer.balance > 0
                  ? t("Already owes {amount}", { amount: formatMoney(customer.balance) })
                  : (customer.phone ?? undefined)
                : isNewCustomer
                  ? t("New customer will be added")
                  : mode === "sale"
                    ? t("Leave empty for a walk-in cash sale")
                    : undefined
            }
          >
            <Combobox
              label="Customer"
              value={customerText}
              placeholder={t("Search or type a new name")}
              options={filteredCustomers}
              onText={(text) => {
                setCustomerText(text);
                setCustomer(null);
              }}
              onPick={(c) => {
                setCustomer(c);
                setCustomerText(c.name);
              }}
              render={(c) => ({ key: c.id, title: c.name, hint: c.balance > 0 ? t("owes {amount}", { amount: formatMoney(c.balance) }) : (c.phone ?? undefined) })}
            />
          </Field>
          <Field label={t("Date")}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} max={addDays(todayISO(), 1)} />
          </Field>
        </div>
        {isNewCustomer ? (
          <Field label={t("New customer's mobile (optional)")}>
            <Input inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="98XXXXXXXX" />
          </Field>
        ) : null}
      </Card>

      <Card className="p-0">
        <div className="hidden grid-cols-[1fr_80px_110px_100px_110px_32px] gap-2 border-b border-line-2 px-4 py-2 text-[12px] text-fg-3 @xl:grid">
          <span>{t("Item")}</span>
          <span>{t("Qty")}</span>
          <span>{t("Rate (Rs)")}</span>
          <span>{t("Discount")}</span>
          <span className="text-right">{t("Amount")}</span>
          <span />
        </div>
        <div className="flex flex-col">
          {lines.map((line, index) => {
            const product = products.find((p) => p.id === line.productId);
            const amount = n(line.qty) * n(line.price) - n(line.discount);
            const hasPack = mode === "sale" && !!product?.pack_unit && !!product.pack_size;
            const factor = line.byPack && hasPack ? product!.pack_size! : 1;
            return (
              <div key={line.key} className="grid grid-cols-[1fr_32px] gap-2 border-b border-line px-4 py-2 @xl:grid-cols-[1fr_80px_110px_100px_110px_32px] @xl:items-start">
                <div className="col-span-1 min-w-0">
                  <Combobox
                    label={`Item ${index + 1}`}
                    value={line.name}
                    placeholder={t("Product or item name")}
                    options={productMatches(line.name)}
                    onText={(text) => update(line.key, { name: text, productId: null, byPack: false })}
                    onPick={(p) => update(line.key, { name: p.name, productId: p.id, price: String(toRupees(p.sell_price)), byPack: false })}
                    render={(p) => ({ key: p.id, title: p.name, hint: `${formatMoney(p.sell_price)} · ${formatQty(p.stock)} ${p.unit}` })}
                  />
                  {hasPack ? (
                    <div className="mt-1 flex items-center gap-1 text-[12px]" role="group" aria-label={t("Sell by")}>
                      {[false, true].map((pack) => (
                        <button
                          key={String(pack)}
                          type="button"
                          aria-pressed={!!line.byPack === pack}
                          onClick={() =>
                            update(line.key, {
                              byPack: pack,
                              // Switching unit moves the rate to the matching per-piece or per-pack price.
                              price: String(Math.round(toRupees(product!.sell_price) * (pack ? product!.pack_size! : 1) * 100) / 100),
                            })
                          }
                          className={cx("h-7 rounded border px-2", !!line.byPack === pack ? "border-accent bg-accent-soft text-accent" : "border-line-2 text-fg-3")}
                        >
                          {pack ? `${product!.pack_unit} (${formatQty(product!.pack_size!)} ${product!.unit})` : product!.unit}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {product && mode === "sale" && n(line.qty) * factor > product.stock ? (
                    <div className="mt-1 text-[12px] text-warning">{t("Only {qty} in stock", { qty: `${formatQty(product.stock)} ${product.unit}` })}</div>
                  ) : null}
                </div>
                <button type="button" aria-label={`${t("Remove item")} ${index + 1}`} className="flex size-8 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-danger @xl:order-last" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== line.key) : [emptyLine()]))}>
                  <IconTrash size={15} />
                </button>
                <div className="col-span-2 grid grid-cols-3 gap-2 @xl:col-span-3 @xl:grid-cols-[80px_110px_100px]">
                  <Input aria-label={`Quantity ${index + 1}`} type="number" inputMode="decimal" min="0" step="any" value={line.qty} onChange={(e) => update(line.key, { qty: e.target.value })} />
                  <Input aria-label={`Rate ${index + 1}`} type="number" inputMode="decimal" min="0" step="any" value={line.price} onChange={(e) => update(line.key, { price: e.target.value })} placeholder="0" />
                  <Input aria-label={`Discount ${index + 1}`} type="number" inputMode="decimal" min="0" step="any" value={line.discount} onChange={(e) => update(line.key, { discount: e.target.value })} placeholder="0" />
                </div>
                <div className="col-span-2 flex h-8 items-center justify-end tabular font-medium @xl:col-span-1">{formatMoney(toPaisa(amount))}</div>
              </div>
            );
          })}
        </div>
        <div className="px-4 py-2">
          <Button variant="ghost" size="sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            <IconPlus size={14} /> {t("Add item")}
          </Button>
        </div>
      </Card>

      <div className="grid gap-4 @3xl:grid-cols-[1fr_320px]">
        <Card className="flex flex-col gap-3 p-4">
          {mode === "sale" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("Paid now (Rs)")}>
                  <Input type="number" inputMode="decimal" min="0" step="any" value={paid === null ? String(Math.round(total * 100) / 100) : paid} onChange={(e) => setPaid(e.target.value)} />
                </Field>
                <Field label={t("Paid by")}>
                  <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setPaid(null)}>
                  {t("Fully paid")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPaid("0")}>
                  {t("All udhaaro")}
                </Button>
              </div>
              {due > 0 ? (
                <Field label={t("Promised to pay by (optional)")}>
                  <Input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} />
                </Field>
              ) : null}
            </>
          ) : (
            <Field label={t("Valid until")}>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
          )}
          <Field label={t("Note")}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Optional")} />
          </Field>
        </Card>
        <Card className="flex flex-col gap-2 p-4">
          <div className="flex justify-between text-fg-2">
            <span>{t("Subtotal")}</span>
            <span className="tabular">{formatMoney(toPaisa(subtotal))}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-fg-2">
            <span>{t("Bill discount")}</span>
            <Input aria-label="Bill discount" className="w-28 text-right" type="number" min="0" step="any" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
          </div>
          <div className="flex justify-between border-t border-line-2 pt-2 text-[16px] font-semibold">
            <span>{t("Total")}</span>
            <span className="tabular" data-testid="bill-total">
              {formatMoney(toPaisa(total))}
            </span>
          </div>
          {mode === "sale" && due > 0 ? (
            <div className="flex justify-between rounded-md bg-warning-soft px-2 py-1.5 font-medium text-warning">
              <span>{t("Udhaaro")}</span>
              <span className="tabular">{formatMoney(toPaisa(due))}</span>
            </div>
          ) : null}
          {mode === "sale" && due > 0 && !customer && !isNewCustomer ? <p className="text-[12px] text-danger">{t("Add a customer name to give udhaaro.")}</p> : null}
          {error ? <p className="text-[12px] text-danger">{error}</p> : null}
          <Button type="submit" variant="primary" size="lg" disabled={pending || total < 0} className="mt-1">
            {pending ? t("Saving…") : mode === "sale" ? t("Save sale") : t("Save quotation")}
          </Button>
        </Card>
      </div>
    </form>
  );
}
