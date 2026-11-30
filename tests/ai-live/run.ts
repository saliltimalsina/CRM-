/*
 * Live AI QA for Khata. Talks to a running production server (default http://localhost:3200) with REAL keys.
 *
 *   npx tsx tests/ai-live/run.ts setup            # create shop + seed products/customers/credit sales (UI)
 *   npx tsx tests/ai-live/run.ts fixtures         # render images/PDFs/voice into tests/ai-live/fixtures
 *   npx tsx tests/ai-live/run.ts cases [ID...]    # text, devanagari, image, pdf, voice, follow-up cases
 *   AI_LIVE_BASE=http://localhost:3201 npx tsx tests/ai-live/run.ts fallback   # server started with GROQ_API_KEY=invalid
 *   npx tsx tests/ai-live/run.ts commit           # 5 drafts saved through the UI, then balances verified
 *   npx tsx tests/ai-live/run.ts report           # writes tests/ai-live/results.md
 *
 * Calls are spaced AI_LIVE_SPACING_MS apart (default 20s) to respect free-tier limits.
 */
import fs from "node:fs";
import path from "node:path";
import { FALLBACK_CASES, FOLLOWUP_CASES, IMAGE_CASES, passed, PDF_CASES, score, TEXT_CASES, VOICE_CASES, type Case } from "./cases";
import { makeFixtures } from "./fixtures";
import { aiCall, BASE, csv, DIR, launch, loadResults, loggedInContext, saveRecord, sleep, SPACING_MS, type CallRecord } from "./lib";
import { seed } from "./seed";

const COMMIT_JSON = path.join(DIR, "commit-results.json");

async function runCases(cases: Case[]) {
  const browser = await launch();
  const context = await loggedInContext(browser);
  try {
    for (const c of cases) {
      let history = c.history;
      if (c.id === "F02") {
        const prev = loadResults().find((r) => r.id === "F01");
        const res = prev?.result as { kind?: string; reply?: string; draft?: { type: string } } | undefined;
        // Same shape the UI sends: assistant text is the reply plus "[draft <type>]".
        const assistantText = res ? (res.kind === "draft" ? `${res.reply} [draft ${res.draft?.type}]` : res.reply ?? "") : "";
        history = [
          { role: "user", text: "Ram Sharma lai 2 shirt 4000" },
          ...(assistantText ? [{ role: "assistant" as const, text: assistantText }] : []),
        ];
      }
      const { status, json, latencyMs, retried429 } = await aiCall(context, { text: c.text, files: c.file ? [c.file] : [], history });
      const record: CallRecord = {
        id: c.id,
        category: c.category,
        input: c.text,
        files: c.file ? [path.basename(c.file.path)] : [],
        history,
        expected: c.expected,
        base: BASE,
        status,
        latencyMs,
        retried429,
        result: json,
        at: new Date().toISOString(),
      };
      saveRecord(record);
      const s = score(c.expect, json as Record<string, unknown>);
      const r = json as { kind?: string; provider?: string };
      console.log(`${c.id} ${passed(s) ? "PASS" : "FAIL"} ${status} ${latencyMs}ms ${r.kind} ${r.provider ?? ""} ${s.notes.join("; ")}`);
    }
  } finally {
    await browser.close();
  }
}

type CommitCase = { id: string; text: string; expected: string; verify: (before: Snapshot, after: Snapshot) => string[] };
type Snapshot = { customers: Record<string, string>[]; products: Record<string, string>[]; expenses: Record<string, string>[]; sales: Record<string, string>[] };

const bal = (s: Snapshot, name: string) => Number(s.customers.find((c) => c.Name === name)?.Balance ?? NaN);
const stock = (s: Snapshot, name: string) => Number(s.products.find((p) => p.Name === name)?.Stock ?? NaN);

const COMMIT_CASES: CommitCase[] = [
  {
    id: "C01",
    text: "Ram Sharma lai 2 shirt 4000, 1000 diyo baaki udhaaro",
    expected: "sale saved; Ram Sharma balance +3000; Shirt stock -2",
    verify: (b, a) => {
      const out: string[] = [];
      if (bal(a, "Ram Sharma") - bal(b, "Ram Sharma") !== 3000) out.push(`Ram Sharma balance ${bal(b, "Ram Sharma")} -> ${bal(a, "Ram Sharma")}`);
      if (stock(b, "Shirt") - stock(a, "Shirt") !== 2) out.push(`Shirt stock ${stock(b, "Shirt")} -> ${stock(a, "Shirt")}`);
      return out;
    },
  },
  {
    id: "C02",
    text: "Sita didi le 2000 esewa bata tirin",
    expected: "payment saved; Sita Gurung balance -2000",
    verify: (b, a) => (bal(b, "Sita Gurung") - bal(a, "Sita Gurung") === 2000 ? [] : [`Sita balance ${bal(b, "Sita Gurung")} -> ${bal(a, "Sita Gurung")}`]),
  },
  {
    id: "C03",
    text: "bijuli bill 2300",
    expected: "expense Electricity 2300 saved",
    verify: (b, a) => (a.expenses.length === b.expenses.length + 1 && a.expenses.some((e) => e.Category === "Electricity" && Number(e.Amount) === 2300) ? [] : [`expenses: ${JSON.stringify(a.expenses)}`]),
  },
  {
    id: "C04",
    text: "maal aayo: 20 shirt 1100 ko dar, Kathmandu Wholesale bata, 10000 tiryo",
    expected: "purchase saved; Shirt stock +20",
    verify: (b, a) => (stock(a, "Shirt") - stock(b, "Shirt") === 20 ? [] : [`Shirt stock ${stock(b, "Shirt")} -> ${stock(a, "Shirt")}`]),
  },
  {
    id: "C05",
    text: "Ram lai 1 jacket",
    expected: "ambiguous customer; pressing Save without choosing must NOT silently create a new customer 'Ram' (should block or force a choice)",
    verify: (b, a) => {
      const out: string[] = [];
      const added = a.customers.filter((c) => !b.customers.some((x) => x.Name === c.Name));
      if (added.length) out.push(`Save created new customer(s): ${added.map((c) => `${c.Name} (balance ${c.Balance})`).join(", ")}`);
      if (a.sales.length !== b.sales.length) out.push(`sale saved without a customer choice (${a.sales.length - b.sales.length} new)`);
      return out;
    },
  },
];

async function runCommit() {
  const browser = await launch();
  const context = await loggedInContext(browser);
  const snap = async (): Promise<Snapshot> => ({ customers: await csv(context, "customers"), products: await csv(context, "products"), expenses: await csv(context, "expenses"), sales: await csv(context, "sales") });
  const results: unknown[] = [];
  try {
    for (const c of COMMIT_CASES) {
      await sleep(SPACING_MS);
      const before = await snap();
      const page = await context.newPage();
      await page.goto("/");
      const box = page.getByLabel("Tell Khata AI what happened");
      await box.fill(c.text);
      const started = Date.now();
      const respPromise = page.waitForResponse((r) => r.url().endsWith("/api/ai"), { timeout: 180_000 });
      await box.press("Enter");
      const resp = await respPromise;
      const ai = await resp.json();
      const latencyMs = Date.now() - started;
      const card = page.getByTestId("draft-card");
      let saveMsg = "";
      let errors: string[] = [];
      try {
        await card.waitFor({ timeout: 15_000 });
        await card.getByRole("button", { name: "Save" }).click();
        await page.waitForTimeout(2500);
        saveMsg = (await page.locator("[role=status], [role=alert], [data-testid=draft-card]").allInnerTexts()).join(" | ").replace(/\s+/g, " ").slice(0, 300);
      } catch (e) {
        errors.push(`UI: ${(e as Error).message.split("\n")[0]}`);
      }
      const after = await snap();
      errors = [...errors, ...c.verify(before, after)];
      results.push({ id: c.id, input: c.text, expected: c.expected, ai, latencyMs, saveMsg, pass: errors.length === 0, errors });
      console.log(`${c.id} ${errors.length ? "FAIL" : "PASS"} ${latencyMs}ms ${ai.provider ?? ""} ${errors.join("; ")} :: ${saveMsg}`);
      await page.screenshot({ path: path.join(DIR, "fixtures", `commit-${c.id}.png`) });
      await page.close();
    }
    const final = await snap();
    results.push({ id: "final-state", customers: final.customers, products: final.products });
  } finally {
    fs.writeFileSync(COMMIT_JSON, JSON.stringify(results, null, 2));
    await browser.close();
  }
}

// Replays the recorded ambiguous T08 draft (no AI call) and presses Save without choosing a Ram.
async function runCommitAmbiguous() {
  const t08 = loadResults().find((r) => r.id === "T08");
  if (!t08) throw new Error("run case T08 first");
  const browser = await launch();
  const context = await loggedInContext(browser);
  const before = await csv(context, "customers");
  const beforeSales = await csv(context, "sales");
  const page = await context.newPage();
  await page.route("**/api/ai", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(t08.result) }));
  await page.goto("/");
  const box = page.getByLabel("Tell Khata AI what happened");
  await box.fill("Ram lai 1 jacket");
  await box.press("Enter");
  const card = page.getByTestId("draft-card");
  await card.waitFor();
  const selected = await card.getByRole("combobox", { name: "Customer" }).evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent);
  const saveEnabled = await card.getByRole("button", { name: "Save" }).isEnabled();
  await card.getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(2500);
  const msg = (await page.locator("main, body").first().innerText()).match(/Saved [A-Z]+-\d+|More than one customer[^\n]*/)?.[0] ?? "";
  await page.screenshot({ path: path.join(DIR, "fixtures", "commit-C06.png") });
  const after = await csv(context, "customers");
  const afterSales = await csv(context, "sales");
  // Multiset difference by name (export order is not creation order).
  const left = before.map((c) => c.Name);
  const added = after.filter((c) => {
    const i = left.indexOf(c.Name);
    if (i >= 0) {
      left.splice(i, 1);
      return false;
    }
    return true;
  });
  const errors: string[] = [];
  if (saveEnabled) errors.push(`Save enabled while ambiguous (select showed "${selected}")`);
  if (added.length) errors.push(`Save created new customer(s): ${added.map((c) => c.Name).join(", ")}`);
  const newSale = afterSales.find((x) => !beforeSales.some((b) => b.Bill === x.Bill));
  if (newSale) errors.push(`sale ${newSale.Bill} saved to customer "${newSale.Customer}" (total ${newSale.Total})`);
  const record = { id: "C06", input: "Ram lai 1 jacket (replayed ambiguous T08 draft)", expected: "Save blocked until a Ram is chosen; no new 'Ram' customer", ai: t08.result, latencyMs: 0, saveMsg: msg, pass: errors.length === 0, errors };
  const all = JSON.parse(fs.readFileSync(COMMIT_JSON, "utf8")) as { id: string }[];
  const final = all.filter((r) => r.id !== "C06" && r.id !== "final-state");
  fs.writeFileSync(COMMIT_JSON, JSON.stringify([...final, record, ...all.filter((r) => r.id === "final-state")], null, 2));
  console.log(`C06 ${record.pass ? "PASS" : "FAIL"} ${errors.join("; ")} :: ${msg}`);
  await browser.close();
}

function cell(v: unknown) {
  return String(v ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function summarizeResult(res: Record<string, any>) {
  if (!res) return "";
  const d = res.draft;
  if (res.kind === "draft" && d) {
    const cust = d.customer ? `${d.customer.name}[${d.customer.status}${d.customer.candidates?.length ? `:${d.customer.candidates.map((c: any) => c.name).join("/")}` : ""}]` : d.type === "customer" ? `${d.name} ${d.phone ?? ""}` : "walk-in";
    const items = (d.items ?? []).map((i: any) => `${i.name} ${i.qty}x${i.unitPrice ?? i.unitCost}${i.discount ? ` -${i.discount}` : ""}${i.status === "new" ? "(new)" : ""}`).join(", ");
    const parts = [
      `draft:${d.type}`,
      d.type === "purchase" ? `supplier=${d.supplierName}` : d.type === "expense" ? `cat=${d.category}` : d.type === "product" ? `${d.name} sell=${d.sellPrice} cost=${d.costPrice} stock=${d.stock}` : `cust=${cust}`,
      items && `items=${items}`,
      d.discount ? `billDisc=${d.discount}` : "",
      d.paid !== undefined ? `paid=${d.paid}` : "",
      d.amount !== undefined ? `amt=${d.amount}` : "",
      d.method ? `method=${d.method}` : "",
      d.date ? `date=${d.date}` : "",
      d.note ? `note="${d.note}"` : "",
      res.warnings?.length ? `warn=${res.warnings.join(" / ")}` : "",
      res.transcript ? `transcript="${res.transcript}"` : "",
    ];
    return parts.filter(Boolean).join("; ");
  }
  return `${res.kind}: ${String(res.reply ?? res.raw ?? "").slice(0, 160)}${res.table ? ` [table ${res.table.rows?.length} rows]` : ""}${res.transcript ? ` transcript="${res.transcript}"` : ""}`;
}

function report() {
  const all = [...TEXT_CASES, ...IMAGE_CASES, ...PDF_CASES, ...VOICE_CASES, ...FOLLOWUP_CASES, ...FALLBACK_CASES];
  const records = loadResults();
  const rows: string[] = [];
  const byCat: Record<string, { pass: number; total: number }> = {};
  const dims: Record<string, { pass: number; total: number }> = {};
  const latency: Record<string, number[]> = {};
  for (const c of all) {
    const r = records.find((x) => x.id === c.id);
    if (!r) continue;
    const res = r.result as Record<string, any>;
    const s = score(c.expect, res);
    const ok = passed(s);
    byCat[c.category] ??= { pass: 0, total: 0 };
    byCat[c.category].total++;
    if (ok) byCat[c.category].pass++;
    for (const k of ["intent", "customer", "items", "payment", "noInvent"] as const) {
      if (s[k] === null) continue;
      dims[k] ??= { pass: 0, total: 0 };
      dims[k].total++;
      if (s[k]) dims[k].pass++;
    }
    const prov = String(res?.provider ?? "(none)");
    (latency[prov] ??= []).push(r.latencyMs);
    const mark = (v: boolean | null) => (v === null ? "–" : v ? "✓" : "✗");
    rows.push(
      `| ${c.id} | ${cell(c.text || "(empty)")}${r.files.length ? ` + ${r.files.join(",")}` : ""} | ${cell(c.expected)} | ${cell(summarizeResult(res))} | ${cell(prov)} | ${r.latencyMs} | ${mark(s.intent)} | ${mark(s.customer)} | ${mark(s.items)} | ${mark(s.payment)} | ${mark(s.noInvent)} | **${ok ? "PASS" : "FAIL"}** ${cell(s.notes.join("; "))} |`,
    );
  }
  let commitRows = "";
  try {
    const commits = JSON.parse(fs.readFileSync(COMMIT_JSON, "utf8")) as any[];
    commitRows = commits
      .filter((c) => c.id !== "final-state")
      .map((c) => `| ${c.id} | ${cell(c.input)} | ${cell(c.expected)} | ${cell(summarizeResult(c.ai))} | ${cell(c.ai?.provider)} | ${c.latencyMs} | **${c.pass ? "PASS" : "FAIL"}** ${cell(c.errors.join("; "))} |`)
      .join("\n");
    byCat.commit = { pass: commits.filter((c) => c.pass).length, total: commits.filter((c) => c.id !== "final-state").length };
  } catch {}
  const pct = (p: number, t: number) => `${p}/${t} (${t ? Math.round((p / t) * 100) : 0}%)`;
  const totals = Object.entries(byCat).filter(([k]) => k !== "commit").reduce((a, [, v]) => ({ pass: a.pass + v.pass, total: a.total + v.total }), { pass: 0, total: 0 });
  const lat = Object.entries(latency)
    .map(([p, ls]) => {
      const sorted = [...ls].sort((a, b) => a - b);
      return `| ${p} | ${ls.length} | ${sorted[Math.floor(sorted.length / 2)]} | ${sorted[sorted.length - 1]} |`;
    })
    .join("\n");
  const md = `# Khata AI live QA results

Generated ${new Date().toISOString()} by \`npx tsx tests/ai-live/run.ts report\`. Raw responses: \`tests/ai-live/results.json\`, \`tests/ai-live/commit-results.json\`.
Shop "today" = 2026-11-30 (BS 2083/08/14). Seed: Ram Sharma owes 3500, Sita Gurung owes 2500.

## Accuracy by category

| Category | Pass |
|---|---|
${Object.entries(byCat).map(([k, v]) => `| ${k} | ${pct(v.pass, v.total)} |`).join("\n")}
| **all /api/ai cases** | **${pct(totals.pass, totals.total)}** |

## Accuracy by dimension (cases where the dimension applies)

| Dimension | Pass |
|---|---|
${Object.entries(dims).map(([k, v]) => `| ${k} | ${pct(v.pass, v.total)} |`).join("\n")}

## Latency by provider (ms)

| provider:model | calls | median | max |
|---|---|---|---|
${lat}

## Cases

Columns: intent / customer (or supplier) / items+prices / paid+method+date+category / no invented data.

| ID | Input | Expected | Actual (/api/ai) | Provider | ms | Int | Cust | Items | Pay | NoInv | Result |
|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}

## Commit through the UI (draft → Save → verify CSV exports)

| ID | Input | Expected | AI draft | Provider | ms | Result |
|---|---|---|---|---|---|---|
${commitRows}
`;
  fs.writeFileSync(path.join(DIR, "results.md"), md);
  console.log(md.split("## Cases")[0]);
}

async function main() {
  const [phase, ...ids] = process.argv.slice(2);
  const pick = (cases: Case[]) => (ids.length ? cases.filter((c) => ids.includes(c.id)) : cases);
  if (phase === "setup") {
    const browser = await launch();
    const context = await loggedInContext(browser);
    await seed(context);
    console.log(await csv(context, "customers"));
    console.log(await csv(context, "products"));
    await browser.close();
  } else if (phase === "fixtures") {
    const browser = await launch();
    await makeFixtures(browser);
    await browser.close();
  } else if (phase === "cases") {
    const everything = [...TEXT_CASES, ...IMAGE_CASES, ...PDF_CASES, ...VOICE_CASES, ...FOLLOWUP_CASES];
    await runCases(pick(everything));
  } else if (phase === "fallback") {
    await runCases(pick(FALLBACK_CASES));
  } else if (phase === "commit") {
    await runCommit();
  } else if (phase === "commit-ambiguous") {
    await runCommitAmbiguous();
  } else if (phase === "report") {
    report();
  } else {
    console.log("phases: setup | fixtures | cases [IDs] | fallback | commit | report");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
