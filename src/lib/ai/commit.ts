import { z } from "zod";
import { tx } from "../db";
import { toPaisa } from "../format";
import { assert, UserError, type Actor } from "../services/core";
import { createCustomer, recordCustomerPayment } from "../services/customers";
import { createExpense } from "../services/expenses";
import { createProduct, getProduct, updateProduct } from "../services/products";
import { createPurchase, recordSupplierPayment } from "../services/suppliers";
import { createQuotation } from "../services/quotations";
import { createOpeningBalance, createSale } from "../services/sales";
import { bestMatch } from "./match";
import { listProducts } from "../services/products";

const money = z.coerce.number().finite().min(0);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();

const customerBase = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim(),
  phone: z.string().trim().nullable().optional(),
  status: z.enum(["matched", "new", "ambiguous"]).optional(),
});

const customerRef = customerBase
  .nullable()
  // Two customers matched and nobody picked one: saving would create a duplicate person.
  .refine((c) => !c || c.id !== null || c.status !== "ambiguous", "Choose which customer this is");

const saleItem = z.object({
  productId: z.number().int().positive().nullable(),
  name: z.string().trim().min(1, "Every item needs a name"),
  qty: z.coerce.number().finite().positive("Quantity must be more than zero"),
  unitPrice: money,
  discount: money.default(0),
  byPack: z.boolean().optional(),
});

const draftSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sale"), customer: customerRef, items: z.array(saleItem).min(1, "Add at least one item"), discount: money.default(0), paid: money, method: z.string(), date, dueDate: date, note: z.string().nullable().optional() }),
  z.object({ type: z.literal("quotation"), customer: customerRef, items: z.array(saleItem).min(1, "Add at least one item"), discount: money.default(0), date, validUntil: date, note: z.string().nullable().optional() }),
  z.object({ type: z.literal("payment"), customer: customerRef, amount: money.positive("Amount must be more than zero"), method: z.string(), date, note: z.string().nullable().optional() }),
  z.object({ type: z.literal("expense"), category: z.string().trim().min(1), amount: money.positive("Amount must be more than zero"), method: z.string(), date, note: z.string().nullable().optional() }),
  z.object({
    type: z.literal("purchase"),
    supplierName: z.string().trim().nullable(),
    items: z.array(z.object({ productId: z.number().int().positive().nullable(), name: z.string().trim().min(1), qty: z.coerce.number().finite().positive("Quantity must be more than zero"), unitCost: money, byPack: z.boolean().optional() })).min(1, "Add at least one item"),
    paid: money,
    date,
    note: z.string().nullable().optional(),
  }),
  z.object({
    type: z.literal("supplier_payment"),
    supplier: z.object({ id: z.number().int().positive().nullable(), name: z.string() }).nullable(),
    amount: money.positive("Amount must be more than zero"),
    method: z.string(),
    date,
    note: z.string().nullable().optional(),
  }),
  z.object({
    type: z.literal("opening_balances"),
    date,
    entries: z.array(z.object({ customer: customerBase, amount: money.positive("Every old udhaaro must be more than zero") })).min(1, "Add at least one person"),
  }),
  z.object({ type: z.literal("customer"), name: z.string().trim().min(1, "Name is required"), phone: z.string().trim().nullable().optional(), address: z.string().nullable().optional(), notes: z.string().nullable().optional() }),
  z.object({ type: z.literal("product"), name: z.string().trim().min(1, "Name is required"), sellPrice: money, costPrice: money.default(0), stock: z.coerce.number().finite().nullable().default(null), unit: z.string().trim().default("pcs") }),
]);

export type CommitResult = { message: string; href: string };

function customerArgs(customer: z.infer<typeof customerRef>) {
  if (!customer || !customer.name) return { customerId: null, newCustomer: null };
  if (customer.id) return { customerId: customer.id, newCustomer: null };
  return { customerId: null, newCustomer: { name: customer.name, phone: customer.phone ?? null } };
}

export function commitDraft(actor: Actor, raw: unknown, fileId: number | null): CommitResult {
  const parsed = draftSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.filter((p) => typeof p === "string").join(" ") || "draft";
    throw new UserError(issue?.code === "invalid_type" || issue?.code === "invalid_union_discriminator" ? `Please check the ${field}: it is missing or not valid.` : (issue?.message ?? "Something in the draft is not valid"));
  }
  const draft = parsed.data;
  const aiActor: Actor = { ...actor, source: "ai" };

  switch (draft.type) {
    case "sale": {
      const sale = createSale(aiActor, {
        ...customerArgs(draft.customer),
        items: draft.items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, unitPrice: i.unitPrice * 100, discount: toPaisa(i.discount), byPack: i.byPack })),
        discount: toPaisa(draft.discount),
        paid: toPaisa(draft.paid),
        method: draft.method,
        date: draft.date ?? undefined,
        dueDate: draft.dueDate ?? null,
        note: draft.note ?? null,
        fileId,
      });
      return { message: `Saved ${sale.number}`, href: `/sales/${sale.id}` };
    }
    case "quotation": {
      const quotation = createQuotation(aiActor, {
        ...customerArgs(draft.customer),
        items: draft.items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, unitPrice: i.unitPrice * 100, discount: toPaisa(i.discount) })),
        discount: toPaisa(draft.discount),
        date: draft.date ?? undefined,
        validUntil: draft.validUntil ?? null,
        note: draft.note ?? null,
        fileId,
      });
      return { message: `Saved quotation ${quotation.number}`, href: `/quotations/${quotation.id}` };
    }
    case "payment": {
      assert(draft.customer?.name, "Choose who paid");
      return tx(() => {
        const customerId = draft.customer!.id ?? createCustomer(aiActor, { name: draft.customer!.name, phone: draft.customer!.phone ?? null });
        recordCustomerPayment(aiActor, { customerId, amount: toPaisa(draft.amount), method: draft.method, date: draft.date ?? undefined, note: draft.note ?? null, fileId });
        return { message: "Payment saved", href: `/customers/${customerId}` };
      });
    }
    case "expense": {
      createExpense(aiActor, { category: draft.category, amount: toPaisa(draft.amount), method: draft.method, date: draft.date ?? undefined, note: draft.note ?? null, fileId });
      return { message: "Expense saved", href: "/expenses" };
    }
    case "purchase": {
      const purchase = createPurchase(aiActor, {
        supplierName: draft.supplierName,
        items: draft.items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, unitCost: toPaisa(i.unitCost), byPack: i.byPack })),
        paid: toPaisa(draft.paid),
        date: draft.date ?? undefined,
        note: draft.note ?? null,
        fileId,
      });
      return { message: `Stock purchase ${purchase.number} saved`, href: "/products?tab=purchases" };
    }
    case "supplier_payment": {
      assert(draft.supplier?.id, draft.supplier?.name ? `${draft.supplier.name} is not in your suppliers` : "Choose which supplier you paid");
      recordSupplierPayment(aiActor, { supplierId: draft.supplier.id, amount: toPaisa(draft.amount), method: draft.method, date: draft.date ?? undefined, note: draft.note ?? null, fileId });
      return { message: "Supplier payment saved", href: `/suppliers/${draft.supplier.id}` };
    }
    case "opening_balances": {
      for (const entry of draft.entries) {
        assert(entry.customer.name, "Every line needs a name");
        // Two customers called Ram: saving would put the udhaaro on the wrong khata or create a duplicate.
        assert(entry.customer.id || entry.customer.status !== "ambiguous", `Choose which ${entry.customer.name} this is`);
      }
      return tx(() => {
        for (const entry of draft.entries) {
          const customerId = entry.customer.id ?? createCustomer(aiActor, { name: entry.customer.name, phone: entry.customer.phone ?? null });
          createOpeningBalance(aiActor, { customerId, amount: toPaisa(entry.amount), date: draft.date ?? undefined, note: fileId ? "From khata photo" : null });
        }
        return { message: `Old udhaaro saved for ${draft.entries.length} customer${draft.entries.length === 1 ? "" : "s"}`, href: "/customers?filter=owing" };
      });
    }
    case "customer": {
      const id = createCustomer(aiActor, { name: draft.name, phone: draft.phone ?? null, address: draft.address ?? null, notes: draft.notes ?? null });
      return { message: `${draft.name} added`, href: `/customers/${id}` };
    }
    case "product": {
      const { match } = bestMatch(draft.name, listProducts(actor.shopId), (p) => [p.name], 0.98);
      if (match) {
        const existing = getProduct(actor.shopId, match.item.id)!;
        updateProduct(aiActor, existing.id, {
          name: existing.name,
          sellPrice: toPaisa(draft.sellPrice),
          costPrice: actor.role === "owner" ? toPaisa(draft.costPrice) : undefined,
          stock: draft.stock ?? undefined,
          unit: draft.unit,
        });
        return { message: `${existing.name} updated`, href: `/products/${existing.id}` };
      }
      const id = createProduct(aiActor, { name: draft.name, sellPrice: toPaisa(draft.sellPrice), costPrice: toPaisa(draft.costPrice), stock: draft.stock ?? 0, unit: draft.unit });
      return { message: `${draft.name} added`, href: `/products/${id}` };
    }
  }
}
