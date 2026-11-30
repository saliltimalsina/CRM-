# Khata: an AI-first shop book for Nepal

A simple business app for small shops: **who bought what, how much they paid, and how much they still owe.** It covers customers with a khata (udhaaro ledger), sales with partial payments, suppliers you owe, products and stock, quotations, expenses, the daily cash count and reports. The whole app switches between English and Nepali.

The AI box sits at the center. Type in English, Nepali or Romanized Nepali, speak a voice note, or attach a bill photo, a payment screenshot or a PDF. The AI prepares a draft (a sale, payment, expense, stock purchase, quotation, customer or product) for you to check and save. Nothing is saved until you press **Save**.

```
Ram lai 2 shirt 4000, 1000 diyo baaki udhaaro   → sale: Rs 4,000, paid 1,000, Rs 3,000 on khata
Sita didi le 2000 eSewa bata tirin              → payment against Sita's khata
bijuli bill 2300                                 → expense (Electricity)
[photo of a supplier bill]                       → stock purchase, stock goes up
kasle kati tirna baaki cha?                      → list of who owes what, with WhatsApp reminders
Hari Traders lai 5000 tiryo                      → payment to a supplier, off what you owe them
[photo of the old khata notebook]                → old udhaaro for every name on the page
2 carton Wai Wai                                 → sale by the carton, 60 pieces out of stock
```

## Run it

```bash
npm install
cp .env.example .env.local   # then add your keys
npm run dev                  # http://localhost:3000
```

On first visit you set up the shop (shop name, your name, mobile and password).

**Local demo login** (created during development on this machine): mobile `9800000099`, password `khata-demo-2026`. Delete `data/` to start fresh.

### AI keys (free, no credit card)

| Key | Get it | Used for |
|---|---|---|
| `GROQ_API_KEY` | console.groq.com | Text (`openai/gpt-oss-120b`), photos (`qwen/qwen3.8-27b`), voice (`whisper-large-v3-turbo`) |
| `OPENROUTER_API_KEY` | openrouter.ai | Backup when Groq is busy: free models only (`:free`) |

Groq is tried first; if it fails or hits a rate limit, free OpenRouter models answer. OpenRouter **never** calls a paid model unless `AI_ALLOW_PAID_MODELS=1`. Models can be changed with `GROQ_TEXT_MODELS`, `GROQ_VISION_MODELS`, `OPENROUTER_TEXT_MODELS` and `OPENROUTER_VISION_MODELS` (comma-separated, tried in order).

## What a shop gets

- **Customer khata**: bills, partial payments, advances, returns. Old udhaaro from the paper notebook can be added per customer or read from a photo of the notebook; it counts on the khata but never as a sale.
- **Supplier khata**: what you owe each wholesaler. Every payment is a dated row with a method, settled against the oldest purchase first. Old dues can be added when you create a supplier.
- **Reminders**: WhatsApp, Viber and SMS (from the owner's own phone, free) with the amount and a private link. The link (`/k/<token>`) shows the customer their khata and the shop's payment QR, no login needed. Optional bulk SMS through Sparrow SMS if `SPARROW_SMS_TOKEN` and `SPARROW_SMS_FROM` are set (paid per message).
- **Festivals**: three weeks before Dashain, Tihar, Nepali New Year or the fiscal year end, the dashboard suggests collecting udhaaro. Dashain and Tihar move every year: the confirmed 2026–2027 dates are built in, and owners add later years in Settings.
- **Galla (cash count)**: `/galla` shows the cash that should be in the drawer (yesterday's count + cash in − cash out), split from QR, bank and udhaaro. The owner types what they counted and sees the difference. It also writes a daily summary in Romanized Nepali or Devanagari to send on WhatsApp.
- **Regular customers**: milk every day, newspaper every month. Bill everything not yet billed in one tap.
- **Packs**: a product can also be sold or bought by the pack (1 carton = 12 pcs). Stock stays in pieces.
- **Printing**: A5 PDF bills with the payment QR, and a receipt page sized for 58mm / 80mm thermal printers (`/print/sale/<id>`).
- **Reports** by day, week, BS month and Nepali fiscal year (Shrawan–Ashadh).
- **Cheap phones**: an unfinished bill is kept on the phone if the page reloads or the connection drops, an offline banner says when there is no internet, and tap targets grow on touch screens.

## How it's built

- **Next.js 16** (App Router, server actions), React 19, Tailwind 4. UI modelled on Twenty CRM's calm, dense workspace style: 13px Inter, gray surfaces, one blue accent, side panel, ⌘K search, ⌘J AI.
- **SQLite** through Node's built-in `node:sqlite`, so there's no database server to install. Data lives in `data/khata.db`, and uploads in `data/uploads/`.
- Money is stored as integer **paisa**, so totals never drift. Dates are Nepal time, shown in AD and **Bikram Sambat**.
- `src/lib/services/*`: all business rules (khata, FIFO payment allocation, advances, returns, cancelled bills, stock).
- `src/lib/ai/*`: prompt, provider fallback, lenient JSON parsing, fuzzy name matching ("Ram dai" → Ram Sharma; it asks when there are two Rams), and turning drafts into records.
- Every change is written to an **activity log**, and AI-made records are marked.
- UI text goes through `t()` (`src/lib/i18n.ts`). English is the key and `src/lib/i18n-ne.ts` holds the Nepali; a missing entry falls back to English. Each person picks their language in the sidebar.
- Schema changes are additive (`addColumn` in `db.ts`); one-time data moves are gated by `PRAGMA user_version`.

## Tests

```bash
npm test            # unit tests (services, money math, AI parsing, matching)
npm run test:e2e    # Playwright end-to-end, with a throwaway DB and mock AI
npm run typecheck
```

## Notes

- Bills are labelled "Bill / Estimate". VAT-registered businesses need IRD-approved billing software for official tax invoices.
- WhatsApp sharing uses `wa.me` links (free). The bill link in the message only opens for customers once the app is hosted on a public URL (set `APP_URL`).
- For production, set a strong `SESSION_SECRET` (32+ characters) and back up the `data/` folder.
