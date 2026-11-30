// Safe to import from client components (no Node APIs).
export const PAYMENT_METHODS = ["cash", "bank", "esewa", "khalti", "fonepay", "cheque"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank: "Bank",
  esewa: "eSewa",
  khalti: "Khalti",
  fonepay: "Fonepay QR",
  cheque: "Cheque",
};

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Water",
  "Internet & phone",
  "Transport",
  "Salary & wages",
  "Tea & snacks",
  "Repairs",
  "Supplies",
  "Tax & fees",
  "Other",
] as const;
