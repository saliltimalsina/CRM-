"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { commitDraft } from "@/lib/ai/commit";
import { toPaisa } from "@/lib/format";
import { UserError, type Actor } from "@/lib/services/core";
import { tx } from "@/lib/db";
import { closeCashDay } from "@/lib/services/cash";
import { archiveCustomer, createCustomer, getCustomer, markReminded, recordCustomerPayment, resetCustomerShareToken, updateCustomer } from "@/lib/services/customers";
import { addFestival, deleteFestival } from "@/lib/services/festivals";
import { addRecurring, billRecurring, stopRecurring } from "@/lib/services/recurring";
import { archiveSupplier, createPurchase, createSupplier, paySupplier, recordSupplierPayment, updateSupplier } from "@/lib/services/suppliers";
import { reminderText } from "@/lib/bills";
import { sendSms } from "@/lib/sms";
import { createExpense, deleteExpense } from "@/lib/services/expenses";
import { archiveProduct, createProduct, updateProduct } from "@/lib/services/products";
import { cancelQuotation, convertQuotation, createQuotation } from "@/lib/services/quotations";
import { addSalePayment, createOpeningBalance, createReturn, createSale, voidSale } from "@/lib/services/sales";
import { addStaff, authenticate, changePassword, getShop, hasAnyShop, isDeactivated, resetPassword, setLanguage, setUserActive, setupShop, updateShop } from "@/lib/services/shop";
import { currentUser, endSession, refreshSession, startSession } from "@/lib/session";

export type ActionResult<T = unknown> = { ok: true; data?: T; href?: string; message?: string } | { ok: false; error: string };

async function actor(): Promise<Actor> {
  const user = await currentUser();
  if (!user) throw new UserError("Your session ended. Please log in again.");
  return user;
}

// Every mutation goes through here: auth, friendly errors, and a fresh UI.
async function act<T>(fn: (actor: Actor) => T | Promise<T>, after?: (result: T) => { href?: string; message?: string }): Promise<ActionResult<T>> {
  try {
    const a = await actor();
    const result = await fn(a);
    revalidatePath("/", "layout");
    return { ok: true, data: result, ...(after?.(result) ?? {}) };
  } catch (error) {
    if (error instanceof UserError) return { ok: false, error: error.message };
    console.error("[action]", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const rupees = (value: unknown) => toPaisa(Number(value) || 0);

// ---------- auth ----------

export async function setupAction(input: { shopName: string; ownerName: string; phone: string; password: string }): Promise<ActionResult> {
  if (hasAnyShop()) return { ok: false, error: "This app is already set up. Please log in." };
  try {
    const { userId } = setupShop(input);
    await startSession(userId);
  } catch (error) {
    return { ok: false, error: error instanceof UserError ? error.message : "Could not set up the shop" };
  }
  redirect("/");
}

const failedLogins = new Map<string, { count: number; until: number }>();

export async function loginAction(input: { phone: string; password: string }): Promise<ActionResult> {
  const key = String(input.phone ?? "").replace(/\D/g, "").slice(-10);
  const now = Date.now();
  const record = failedLogins.get(key);
  if (record && record.until > now && record.count >= 10) return { ok: false, error: "Too many wrong tries. Please wait 15 minutes." };
  const user = authenticate(String(input.phone ?? ""), String(input.password ?? ""));
  if (!user) {
    const fresh = record && record.until > now ? record : { count: 0, until: now + 15 * 60_000 };
    failedLogins.set(key, { count: fresh.count + 1, until: fresh.until });
    if (isDeactivated(String(input.phone ?? ""))) return { ok: false, error: "Your access is turned off. Ask the shop owner to turn it back on." };
    return { ok: false, error: "Wrong phone number or password" };
  }
  failedLogins.delete(key);
  await startSession(user.id);
  redirect("/");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

// ---------- customers ----------

type CustomerForm = { name: string; phone?: string; address?: string; notes?: string; promiseDate?: string; openingBalance?: number | null };

export async function createCustomerAction(input: CustomerForm) {
  return act(
    (a) =>
      tx(() => {
        const id = createCustomer(a, input);
        const opening = rupees(input.openingBalance);
        if (opening > 0) createOpeningBalance(a, { customerId: id, amount: opening });
        return id;
      }),
    (id) => ({ href: `/customers/${id}`, message: `${input.name} added` }),
  );
}

export async function openingBalanceAction(input: { customerId: number; amount: number; date?: string; note?: string }) {
  return act((a) => createOpeningBalance(a, { ...input, amount: rupees(input.amount) }), () => ({ message: "Old udhaaro added" }));
}

export async function resetCustomerLinkAction(customerId: number) {
  return act((a) => resetCustomerShareToken(a, customerId), () => ({ message: "New link made. The old link no longer works." }));
}

export async function markRemindedAction(customerId: number, channel: string) {
  return act((a) => markReminded(a, customerId, String(channel).slice(0, 20)));
}

// Paid bulk SMS: owner only, because every message costs the shop money.
export async function sendSmsRemindersAction(customerIds: number[], links: Record<number, string>) {
  return act(
    async (a) => {
      if (a.role !== "owner") throw new UserError("Only the owner can send paid SMS");
      const shop = getShop(a.shopId);
      let sent = 0;
      const failed: string[] = [];
      for (const id of customerIds.slice(0, 200)) {
        const customer = getCustomer(a.shopId, Number(id));
        if (!customer || customer.archived || customer.balance <= 0) continue;
        const result = await sendSms(customer.phone, reminderText(shop.name, customer.name, customer.balance, links[id] ?? null));
        if (result.ok) {
          markReminded(a, customer.id, "SMS");
          sent++;
        } else failed.push(`${customer.name}: ${result.error}`);
      }
      return { sent, failed };
    },
    (r) => ({ message: `${r.sent} SMS sent${r.failed.length ? `, ${r.failed.length} failed` : ""}` }),
  );
}

export async function updateCustomerAction(id: number, input: CustomerForm) {
  return act((a) => updateCustomer(a, id, input), () => ({ message: "Saved" }));
}

export async function archiveCustomerAction(id: number) {
  return act((a) => archiveCustomer(a, id), () => ({ href: "/customers", message: "Customer removed" }));
}

export async function customerPaymentAction(input: { customerId: number; amount: number; method: string; date?: string; note?: string }) {
  return act(
    (a) => recordCustomerPayment(a, { ...input, amount: rupees(input.amount) }),
    () => ({ message: "Payment saved" }),
  );
}

// ---------- products ----------

type ProductForm = { name: string; aliases?: string; unit?: string; sellPrice: number; costPrice?: number; stock?: number | null; lowStockAt?: number | null; packUnit?: string | null; packSize?: number | null };

function productInput(input: ProductForm) {
  return {
    name: input.name,
    aliases: input.aliases,
    unit: input.unit,
    sellPrice: rupees(input.sellPrice),
    costPrice: input.costPrice === undefined || input.costPrice === null ? undefined : rupees(input.costPrice),
    stock: input.stock === undefined || input.stock === null ? undefined : Number(input.stock) || 0,
    lowStockAt: input.lowStockAt === null || input.lowStockAt === undefined || Number.isNaN(Number(input.lowStockAt)) ? null : Number(input.lowStockAt),
    packUnit: input.packUnit === undefined ? undefined : input.packUnit,
    packSize: input.packSize === undefined || input.packSize === null ? null : Number(input.packSize),
  };
}

export async function createProductAction(input: ProductForm) {
  return act((a) => createProduct(a, productInput(input)), (id) => ({ href: `/products/${id}`, message: `${input.name} added` }));
}

export async function updateProductAction(id: number, input: ProductForm) {
  return act((a) => updateProduct(a, id, productInput(input)), () => ({ message: "Saved" }));
}

export async function archiveProductAction(id: number) {
  return act((a) => archiveProduct(a, id), () => ({ href: "/products", message: "Product removed" }));
}

export async function createPurchaseAction(input: {
  supplierId?: number | null;
  supplierName?: string;
  date?: string;
  paid: number;
  method?: string;
  note?: string;
  items: { productId: number | null; name: string; qty: number; unitCost: number; byPack?: boolean }[];
}) {
  return act(
    (a) =>
      createPurchase(a, {
        supplierId: input.supplierId,
        supplierName: input.supplierName,
        date: input.date,
        paid: rupees(input.paid),
        method: input.method,
        note: input.note,
        items: input.items.map((i) => ({ productId: i.productId, name: i.name, qty: Number(i.qty), unitCost: rupees(i.unitCost), byPack: !!i.byPack })),
      }),
    (r) => ({ href: "/products?tab=purchases", message: `${r.number} saved` }),
  );
}

type SupplierForm = { name: string; phone?: string; address?: string; notes?: string; openingDue?: number | null };

export async function createSupplierAction(input: SupplierForm) {
  return act((a) => createSupplier(a, { ...input, openingDue: rupees(input.openingDue) }), (id) => ({ href: `/suppliers/${id}`, message: `${input.name} added` }));
}

export async function updateSupplierAction(id: number, input: Omit<SupplierForm, "openingDue">) {
  return act((a) => updateSupplier(a, id, input), () => ({ message: "Saved" }));
}

export async function archiveSupplierAction(id: number) {
  return act((a) => archiveSupplier(a, id), () => ({ href: "/products?tab=suppliers", message: "Supplier removed" }));
}

export async function paySupplierAction(purchaseId: number, amount: number, method?: string) {
  return act((a) => paySupplier(a, purchaseId, rupees(amount), { method }), () => ({ message: "Supplier payment saved" }));
}

export async function supplierPaymentAction(input: { supplierId: number; amount: number; method: string; date?: string; note?: string }) {
  return act((a) => recordSupplierPayment(a, { ...input, amount: rupees(input.amount) }), () => ({ message: "Supplier payment saved" }));
}

// ---------- sales ----------

type ItemForm = { productId: number | null; name: string; qty: number; unitPrice: number; discount?: number; byPack?: boolean };

type SaleForm = {
  customerId?: number | null;
  newCustomer?: { name: string; phone?: string } | null;
  date?: string;
  items: ItemForm[];
  discount?: number;
  paid: number | null;
  method?: string;
  note?: string;
  dueDate?: string;
};

function itemsInput(items: ItemForm[]) {
  return items.map((i) => ({ productId: i.productId, name: i.name, qty: Number(i.qty), unitPrice: Number(i.unitPrice) * 100, discount: rupees(i.discount), byPack: !!i.byPack }));
}

export async function createSaleAction(input: SaleForm) {
  return act(
    (a) =>
      createSale(a, {
        customerId: input.customerId,
        newCustomer: input.newCustomer,
        date: input.date,
        items: itemsInput(input.items),
        discount: rupees(input.discount),
        paid: input.paid === null || input.paid === undefined ? undefined : rupees(input.paid),
        method: input.method,
        note: input.note,
        dueDate: input.dueDate,
      }),
    (r) => ({ href: `/sales/${r.id}`, message: `${r.number} saved` }),
  );
}

export async function salePaymentAction(input: { saleId: number; amount: number; method: string; date?: string; note?: string }) {
  return act((a) => addSalePayment(a, { ...input, amount: rupees(input.amount) }), () => ({ message: "Payment saved" }));
}

export async function returnAction(input: { saleId: number; items: { saleItemId: number; qty: number }[]; reason?: string; refund: boolean; method?: string }) {
  return act((a) => createReturn(a, input), () => ({ message: "Return saved, stock updated" }));
}

export async function voidSaleAction(saleId: number, reason?: string) {
  return act((a) => voidSale(a, saleId, reason), () => ({ message: "Bill cancelled" }));
}

// ---------- quotations ----------

export async function createQuotationAction(input: Omit<SaleForm, "paid" | "method" | "dueDate"> & { validUntil?: string; customerName?: string }) {
  return act(
    (a) =>
      createQuotation(a, {
        customerId: input.customerId,
        newCustomer: input.newCustomer,
        date: input.date,
        validUntil: input.validUntil,
        items: itemsInput(input.items),
        discount: rupees(input.discount),
        note: input.note,
      }),
    (r) => ({ href: `/quotations/${r.id}`, message: `${r.number} saved` }),
  );
}

export async function convertQuotationAction(id: number, input: { paid: number; method: string }) {
  return act((a) => convertQuotation(a, id, { paid: rupees(input.paid), method: input.method }), (r) => ({ href: `/sales/${r.id}`, message: `Converted to ${r.number}` }));
}

export async function cancelQuotationAction(id: number) {
  return act((a) => cancelQuotation(a, id), () => ({ message: "Quotation cancelled" }));
}

// ---------- expenses ----------

export async function createExpenseAction(input: { category: string; amount: number; date?: string; note?: string; method?: string }) {
  return act((a) => createExpense(a, { ...input, amount: rupees(input.amount) }), () => ({ message: "Expense saved" }));
}

export async function deleteExpenseAction(id: number) {
  return act((a) => deleteExpense(a, id), () => ({ message: "Expense deleted" }));
}

// ---------- galla ----------

export async function closeCashAction(input: { date?: string; counted: number; takenOut?: number; opening?: number | null; note?: string }) {
  return act(
    (a) =>
      closeCashDay(a, {
        date: input.date,
        counted: rupees(input.counted),
        takenOut: rupees(input.takenOut),
        opening: input.opening === null || input.opening === undefined ? null : rupees(input.opening),
        note: input.note,
      }),
    (r) => ({ message: r.difference === 0 ? "Galla closed. Cash matches." : r.difference > 0 ? "Galla closed. You have extra cash." : "Galla closed. Cash is short." }),
  );
}

// ---------- regular customers ----------

export async function addRecurringAction(input: { customerId: number; productId?: number | null; name: string; qty: number; unitPrice: number; frequency: "daily" | "monthly"; startDate?: string }) {
  return act((a) => addRecurring(a, { ...input, qty: Number(input.qty), unitPrice: rupees(input.unitPrice) }), () => ({ message: "Regular item added" }));
}

export async function stopRecurringAction(id: number) {
  return act((a) => stopRecurring(a, id), () => ({ message: "Stopped" }));
}

export async function billRecurringAction(id: number) {
  return act((a) => billRecurring(a, id), (r) => ({ message: `${r.number} made (udhaaro)` }));
}

// ---------- settings ----------

export async function setLanguageAction(language: string) {
  return act((a) => setLanguage(a, language));
}

export async function addFestivalAction(input: { name: string; date: string }) {
  return act((a) => addFestival(a, input), () => ({ message: "Festival added" }));
}

export async function deleteFestivalAction(id: number) {
  return act((a) => deleteFestival(a, id), () => ({ message: "Festival removed" }));
}

export async function updateShopAction(input: { name: string; phone?: string; address?: string; panVatNo?: string; billFooter?: string; lowStockDefault?: number; paymentQrFileId?: number | null }) {
  return act((a) => updateShop(a, input), () => ({ message: "Settings saved" }));
}

export async function addStaffAction(input: { name: string; phone: string; password: string; role?: "owner" | "staff" }) {
  return act((a) => addStaff(a, input), () => ({ message: `${input.name} can now log in` }));
}

export async function setUserActiveAction(userId: number, active: boolean) {
  return act((a) => setUserActive(a, userId, active), () => ({ message: active ? "Access turned on" : "Access turned off" }));
}

export async function changePasswordAction(current: string, next: string) {
  const result = await act((a) => changePassword(a, current, next), () => ({ message: "Password changed. Other devices are logged out." }));
  // Changing the password ends all sessions; keep this device logged in with a fresh one.
  if (result.ok) await refreshSession();
  return result;
}

export async function resetPasswordAction(userId: number, next: string) {
  return act((a) => resetPassword(a, userId, next), () => ({ message: "Password reset. Share the new one with them." }));
}

// ---------- AI ----------

export async function commitDraftAction(draft: unknown, fileId: number | null) {
  return act((a) => commitDraft(a, draft, fileId), (r) => ({ href: r.href, message: r.message }));
}
