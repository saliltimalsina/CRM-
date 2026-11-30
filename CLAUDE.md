@AGENTS.md

# Khata

AI-first shop book for small shops in Nepal: customers with a khata (udhaaro ledger), sales with partial payments, products and stock, quotations, expenses, reports. Users are shop owners with no accounting background. Keep it simple: no new sidebar modules, no accounting jargon in the UI.

## Commands

```bash
npm run dev          # http://localhost:3000 (real AI keys from .env.local)
npm test             # vitest unit tests, in-memory DB
npm run test:e2e     # Playwright: builds nothing, runs `next start` on the existing .next build
npx next build       # run before test:e2e if src/ changed
npm run typecheck    # next typegen + tsc
npx eslint src tests/unit tests/e2e
```

Before calling work done, all of these must pass: typecheck, eslint, `npm test`, `npx next build`, `npm run test:e2e`.

## Layout

- `src/lib/services/*`: every business rule. Server actions and routes stay thin and call these. Each takes an `Actor` (`shopId`, `userId`, `role`, `source`) and must scope every query by `shop_id`.
- `src/app/actions.ts`: all server actions go through `act()` (session check, `UserError` → friendly message, revalidate).
- `src/app/api/*`, `src/app/share/[token]`: AI endpoint, PDFs, files, CSV export, public bill links.
- `src/lib/ai/*`: prompt → provider chain → lenient zod parse (`schema.ts`) → `buildDraft` (fuzzy matching in `match.ts`) → user edits the draft card → `commit.ts` saves.
- `src/components/*`: client UI. `ui.tsx` holds the primitives, `use-action.ts` runs server actions.
- `src/lib/constants.ts`, `format.ts` and `i18n*.ts` are the shared modules safe to import from client components. `services/*` import `node:` modules.

## Rules that matter

- **Money is integer paisa** everywhere in the DB and services. Convert at the edges (`toPaisa`/`toRupees`). Totals are rounded per line in `computeTotals`. Don't recompute totals in rupee floats and send them back; send `paid: null` for "fully paid".
- **Balances are derived, never stored**: sales − payments − returns. Advances are moved with pairs of `method = 'advance'` payment rows that net to zero (see `applyAdvance`). Those rows are hidden from the ledger and excluded from "received".
- **Supplier dues work the same way**: purchases − `supplier_payments` rows. `purchases.paid` is a dead column (moved to rows by the `user_version` 1 migration); don't read or write it.
- **Old udhaaro** is a sale with `kind = 'opening'` and no product. Every sales report filters `kind = 'sale'`; customer balances and "received" include it.
- **Packs**: a line sold or bought by the pack stores `unit_factor` (pieces per pack). Stock moves `qty × unit_factor`; price and `cost_price` on the line are per pack.
- **Dates** are `YYYY-MM-DD` business dates in Asia/Kathmandu (`todayISO()`), never UTC `date('now')`. Show AD and BS (`formatDateBoth`). BS→AD conversion happens in code, never by the model.
- **The AI never writes to the DB.** It returns a draft, and only `commitDraft` (after the user presses Save) creates records. An ambiguous customer (two "Ram"s) must block Save, never create a duplicate.
- **AI providers**: Groq first, then OpenRouter. OpenRouter is restricted to `:free` models unless `AI_ALLOW_PAID_MODELS=1`. Keep `max_tokens` small (Groq free tier is 8K tokens/min). Use `AI_PROVIDER=mock` for tests.
- **Roles**: staff can't see or change cost price or profit, and can't void, archive, delete, cancel quotations, or change settings. Enforce this in services, not only in the UI.
- **Ids from the browser** (customer, product, supplier, file, sale item) must be checked against the shop (`assertOwnFile`, `getCustomer(shopId, id)`, etc.).
- Every mutation calls `logActivity` with a human-readable message. That's the shop's trust trail.
- Sessions carry `session_version`. Bump it to log someone out everywhere (access off, password change).
- **UI text** goes through `t()`: `makeT(user.language)` in server components, `useT()` in client ones. Add the Nepali to `src/lib/i18n-ne.ts` in the same change. Customer-facing pages (`/k/[token]`) show both languages.
- **Schema**: add columns with `addColumn` in `migrate()`; gate one-time data moves on `PRAGMA user_version`.

## Gotchas already hit

- `node:sqlite` is loaded via `process.getBuiltinModule` in `db.ts`, because Turbopack dev can't bundle it. Don't change it back to an import.
- `node:sqlite` rows have a null prototype, which React can't pass to client components. `all()`/`one()` copy them; keep it that way.
- In `useAction`, navigate before calling `onSuccess`, and don't close a modal from a create that navigates away. Closing runs `history.replaceState`, which cancels the push.
- Modals portal to `document.body` (sticky headers create stacking contexts) and render nothing on the server.
- Page layouts use container queries (`@container` on the main pane, `@3xl:`/`@5xl:`), not viewport breakpoints, because the AI side panel shrinks the pane.
- Next 16: `params`/`searchParams`/`cookies()` are async; use `PageProps<"/route">` and `RouteContext<"/route">`. Middleware is called `proxy`. Read `node_modules/next/dist/docs/` before using an API you're unsure of.

## Tests

- Unit (`tests/unit`): `freshShop()` gives a clean in-memory shop; `rs(n)` converts rupees to paisa. Every fixed bug keeps a regression test (`edge-*.test.ts`, `ai-live-regressions.test.ts`).
- E2E (`tests/e2e`): import `test`/`expect` from `./helpers`, whose fixture fails on page errors and 5xx. Use role/label selectors, web-first assertions, and unique names via `uid()`. No sleeps. `mobile.spec.ts` runs only in the Pixel 7 project.
- `tests/ai-live`: manual accuracy runs against the real APIs (`npx tsx tests/ai-live/run.ts`). They spend free-tier quota, so don't run them in CI. Excluded from tsconfig.

## Style

TypeScript strict, functional React components, Tailwind with the tokens in `globals.css` (Twenty-like: 13px Inter, gray surfaces, one blue accent). User-facing text is short and plain, and uses words shop owners use (udhaaro, khata, bill). Comments explain why, not what.
