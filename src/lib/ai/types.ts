// Shapes shared by the AI route and the confirmation cards. Money here is in rupees, not paisa.

export type CustomerRef = {
  id: number | null;
  name: string;
  phone: string | null;
  balance: number | null;
  status: "matched" | "new" | "ambiguous";
  candidates: { id: number; name: string; phone: string | null }[];
};

export type DraftItem = {
  productId: number | null;
  name: string;
  qty: number;
  unitPrice: number;
  discount: number;
  status: "matched" | "new";
  stock: number | null;
  unit: string | null;
  // Sold or bought by the pack ("2 carton"); qty and price are per pack.
  byPack?: boolean;
  packUnit?: string | null;
  packSize?: number | null;
};

export type SupplierRef = {
  id: number | null;
  name: string;
  balance: number | null;
  status: "matched" | "new" | "ambiguous";
  candidates: { id: number; name: string }[];
};

export type SaleDraft = {
  type: "sale";
  customer: CustomerRef | null;
  items: DraftItem[];
  discount: number;
  paid: number;
  method: string;
  date: string;
  dueDate: string | null;
  note: string | null;
};

export type QuotationDraft = {
  type: "quotation";
  customer: CustomerRef | null;
  items: DraftItem[];
  discount: number;
  date: string;
  validUntil: string | null;
  note: string | null;
};

export type PaymentDraft = {
  type: "payment";
  customer: CustomerRef | null;
  amount: number;
  method: string;
  date: string;
  note: string | null;
};

export type ExpenseDraft = {
  type: "expense";
  category: string;
  amount: number;
  method: string;
  date: string;
  note: string | null;
};

export type PurchaseDraft = {
  type: "purchase";
  supplierName: string | null;
  items: { productId: number | null; name: string; qty: number; unitCost: number; status: "matched" | "new"; byPack?: boolean; packUnit?: string | null }[];
  paid: number;
  date: string;
  note: string | null;
};

export type CustomerDraft = { type: "customer"; name: string; phone: string | null; address: string | null; notes: string | null };

export type ProductDraft = { type: "product"; name: string; sellPrice: number; costPrice: number; stock: number | null; unit: string };

export type SupplierPaymentDraft = { type: "supplier_payment"; supplier: SupplierRef | null; amount: number; method: string; date: string; note: string | null };

// A page of the old paper khata: one old-udhaaro line per customer.
export type OpeningBalancesDraft = { type: "opening_balances"; date: string; entries: { customer: CustomerRef; amount: number }[] };

export type Draft = SaleDraft | QuotationDraft | PaymentDraft | ExpenseDraft | PurchaseDraft | CustomerDraft | ProductDraft | SupplierPaymentDraft | OpeningBalancesDraft;

export type AnswerTable = { columns: string[]; rows: string[][]; links?: (string | null)[] };

export type AiResult =
  | { kind: "draft"; reply: string; draft: Draft; fileId: number | null; transcript?: string; provider?: string; warnings: string[] }
  | { kind: "answer"; reply: string; table?: AnswerTable; actions?: { label: string; href: string; external?: boolean }[]; transcript?: string; provider?: string }
  | { kind: "message"; reply: string; transcript?: string; provider?: string }
  | { kind: "error"; reply: string; transcript?: string; provider?: string };

export type HistoryTurn = { role: "user" | "assistant"; text: string };
