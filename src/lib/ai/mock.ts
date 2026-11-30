// Deterministic stand-in for the language model, used only when AI_PROVIDER=mock (end-to-end tests, offline demos).
// Grammar: "sale Ram Sharma: 2 Shirt 4000, 1 Jeans 3500; paid 1000 esewa"
//          "payment Ram Sharma 2000 khalti" · "expense Electricity 2300" · "who owes" · "sales today"
//          "paid supplier Hari Traders 5000" · "khata: Ram 500, Sita 1200" · "kaslai tirnu cha"
export function mockModel(text: string, hasImage: boolean): Record<string, unknown> {
  const input = text.trim();
  const lower = input.toLowerCase();

  if (hasImage) {
    return {
      intent: "sale",
      reply: "I read the bill.",
      customer: { name: "Photo Customer", phone: null },
      items: [{ name: "Notebook", qty: 3, unit_price: 50, line_total: null, discount: 0 }],
      paid_amount: null,
    };
  }

  const sale = /^(sale|quote|quotation)\s+([^:]+):\s*([^;]+)(?:;\s*paid\s+(\d+)(?:\s+(\w+))?)?/i.exec(input);
  if (sale) {
    const items = sale[3].split(",").map((part) => {
      const m = /^\s*(\d+(?:\.\d+)?)\s+(.+?)\s+(\d+(?:\.\d+)?)\s*$/.exec(part);
      if (!m) return { name: part.trim(), qty: 1 };
      // "2 carton Noodles 3000": a leading pack word is the unit.
      const pack = /^(carton|box|dozen|packet)\s+(.+)$/i.exec(m[2]);
      return { name: pack ? pack[2] : m[2], unit: pack ? pack[1] : null, qty: Number(m[1]), line_total: Number(m[3]), unit_price: null, discount: 0 };
    });
    return {
      intent: sale[1].toLowerCase() === "sale" ? "sale" : "quotation",
      reply: "Draft ready.",
      customer: sale[2].trim().toLowerCase() === "walk-in" ? null : { name: sale[2].trim(), phone: null },
      items,
      paid_amount: sale[4] !== undefined ? Number(sale[4]) : null,
      payment_method: sale[5] ?? "cash",
    };
  }

  const payment = /^payment\s+(.+?)\s+(\d+)(?:\s+(\w+))?$/i.exec(input);
  if (payment) {
    return { intent: "payment", customer: { name: payment[1], phone: null }, amount: Number(payment[2]), payment_method: payment[3] ?? "cash" };
  }

  const supplierPay = /^paid supplier\s+(.+?)\s+(\d+)(?:\s+(\w+))?$/i.exec(input);
  if (supplierPay) return { intent: "supplier_payment", supplier: { name: supplierPay[1] }, amount: Number(supplierPay[2]), payment_method: supplierPay[3] ?? "cash" };

  // "khata: Ram Sharma 500, Sita 1200"
  const khata = /^khata:\s*(.+)$/i.exec(input);
  if (khata) {
    const entries = khata[1].split(",").map((part) => {
      const m = /^\s*(.+?)\s+(\d+(?:\.\d+)?)\s*$/.exec(part);
      return m ? { name: m[1], amount: Number(m[2]) } : null;
    });
    return { intent: "khata_import", entries: entries.filter(Boolean) };
  }

  const expense = /^expense\s+(.+?)\s+(\d+)$/i.exec(input);
  if (expense) return { intent: "expense", category: expense[1], amount: Number(expense[2]) };

  if (lower.includes("tirnu") || lower.includes("payable")) return { intent: "query", query: { type: "payables" } };
  if (lower.includes("owe") || lower.includes("baaki")) return { intent: "query", query: { type: "dues" } };
  if (lower.includes("sales")) return { intent: "query", query: { type: "sales_summary", period: "today" } };
  if (lower.includes("low stock")) return { intent: "query", query: { type: "low_stock" } };

  return { intent: "chat", reply: "Mock AI: try “sale Ram: 2 Shirt 4000; paid 1000”." };
}
