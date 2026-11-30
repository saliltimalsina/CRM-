export const SALE_STATUS_TONE = { paid: "green", partial: "orange", unpaid: "red", voided: "gray" } as const;
export const SALE_STATUS_LABEL = { paid: "Paid", partial: "Partly paid", unpaid: "Unpaid", voided: "Cancelled" } as const;
export const QUOTE_STATUS_TONE = { open: "blue", converted: "green", cancelled: "gray" } as const;
export const QUOTE_STATUS_LABEL = { open: "Open", converted: "Sold", cancelled: "Cancelled" } as const;
