import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { FIX, OWNER } from "./lib";

const hand = `font-family: 'Bradley Hand', 'Noteworthy', 'Marker Felt', cursive;`;

// A cash memo written BY this shop to a customer (should become a SALE).
export const cashMemoHtml = `<html><body style="margin:0;background:#f6f1e1">
<div id="doc" style="width:560px;padding:28px 32px;background:#fbf7ea;${hand}color:#1d2a6b;border:1px solid #c9bf9f">
  <div style="text-align:center;font-size:26px;font-weight:bold">${OWNER.shop}</div>
  <div style="text-align:center;font-size:14px">Newroad, Kathmandu · Ph 9851000001</div>
  <div style="text-align:center;font-size:18px;margin:6px 0;text-decoration:underline">CASH MEMO</div>
  <div style="display:flex;justify-content:space-between;font-size:17px"><span>No. 0147</span><span>Date: 2083/08/14</span></div>
  <div style="font-size:19px;margin:8px 0">M/s: Sita Gurung</div>
  <table style="width:100%;border-collapse:collapse;font-size:19px" border="1" cellpadding="5">
    <tr><th>S.N.</th><th>Particulars</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>
    <tr><td>1</td><td>Shirt</td><td>2</td><td>2000</td><td>4000</td></tr>
    <tr><td>2</td><td>Jeans pant</td><td>1</td><td>3500</td><td>3500</td></tr>
    <tr><td colspan="4" style="text-align:right">Total</td><td>7500</td></tr>
    <tr><td colspan="4" style="text-align:right">Advance</td><td>2000</td></tr>
    <tr><td colspan="4" style="text-align:right">Due</td><td>5500</td></tr>
  </table>
  <div style="margin-top:14px;font-size:16px">In words: Seven thousand five hundred only</div>
  <div style="text-align:right;margin-top:22px;font-size:16px">Signature ________</div>
</div></body></html>`;

// eSewa-like success screen (should become a PAYMENT from Sita Gurung).
export const esewaHtml = `<html><body style="margin:0;background:#fff;font-family:-apple-system,Helvetica,Arial,sans-serif">
<div id="doc" style="width:390px;height:760px;background:#fff;border:1px solid #ddd">
  <div style="background:#60bb46;color:#fff;padding:14px 16px;font-size:18px;font-weight:600">eSewa</div>
  <div style="text-align:center;padding:30px 16px">
    <div style="width:72px;height:72px;border-radius:50%;background:#60bb46;color:#fff;font-size:44px;line-height:72px;margin:0 auto">&#10003;</div>
    <div style="font-size:20px;font-weight:600;margin-top:16px">Payment Received</div>
    <div style="font-size:34px;font-weight:700;margin-top:8px">Rs. 2,000.00</div>
    <div style="color:#666;margin-top:6px">received from Sita Gurung (98222*****)</div>
  </div>
  <div style="padding:0 20px;font-size:15px;line-height:2">
    <div style="display:flex;justify-content:space-between"><span style="color:#777">Transaction ID</span><span>0GK7Q2WZ9X</span></div>
    <div style="display:flex;justify-content:space-between"><span style="color:#777">Date</span><span>2026-11-30 10:42 AM</span></div>
    <div style="display:flex;justify-content:space-between"><span style="color:#777">Received by</span><span>${OWNER.shop}</span></div>
    <div style="display:flex;justify-content:space-between"><span style="color:#777">Remarks</span><span>kapada ko baaki</span></div>
    <div style="display:flex;justify-content:space-between"><span style="color:#777">Service charge</span><span>Rs. 0.00</span></div>
  </div>
  <div style="margin:30px 20px;background:#60bb46;color:#fff;text-align:center;padding:12px;border-radius:6px">Done</div>
</div></body></html>`;

// Supplier invoice addressed TO this shop (should become a PURCHASE).
export const supplierInvoiceHtml = `<html><body style="margin:0;background:#fff;font-family:Georgia,serif">
<div id="doc" style="width:640px;padding:30px;background:#fff;color:#111">
  <div style="font-size:26px;font-weight:bold">Kathmandu Wholesale Suppliers Pvt. Ltd.</div>
  <div style="font-size:13px">Asan, Kathmandu · PAN 601234567 · Ph 01-4223344</div>
  <div style="font-size:20px;margin:14px 0;text-align:center;letter-spacing:2px">TAX INVOICE</div>
  <div style="display:flex;justify-content:space-between;font-size:14px">
    <div>Bill To:<br><b>${OWNER.shop}</b><br>Newroad, Kathmandu</div>
    <div style="text-align:right">Invoice No: KWS-2291<br>Date: 2026-11-29</div>
  </div>
  <table style="width:100%;border-collapse:collapse;font-size:15px;margin-top:14px" border="1" cellpadding="6">
    <tr style="background:#eee"><th>#</th><th>Description</th><th>Qty</th><th>Rate (Rs)</th><th>Amount (Rs)</th></tr>
    <tr><td>1</td><td>Cotton Shirt</td><td>20</td><td>1,100.00</td><td>22,000.00</td></tr>
    <tr><td>2</td><td>Denim Jeans</td><td>10</td><td>2,000.00</td><td>20,000.00</td></tr>
    <tr><td colspan="4" style="text-align:right">Total</td><td>42,000.00</td></tr>
    <tr><td colspan="4" style="text-align:right">Paid</td><td>20,000.00</td></tr>
    <tr><td colspan="4" style="text-align:right"><b>Balance Due</b></td><td><b>22,000.00</b></td></tr>
  </table>
  <div style="margin-top:18px;font-size:13px">Thank you for your business.</div>
</div></body></html>`;

function photoWrap(inner: string) {
  // Rotated, washed-out, slightly blurred "phone photo" of the cash memo on a desk.
  return `<html><body style="margin:0;background:#6b5a45;width:900px;height:900px;overflow:hidden">
<div style="position:absolute;left:150px;top:110px;transform:rotate(-7deg) skewX(2deg);filter:contrast(0.62) brightness(1.08) blur(0.7px) sepia(0.25);box-shadow:12px 16px 30px rgba(0,0,0,.5)">${inner}</div>
<div style="position:absolute;inset:0;background:radial-gradient(circle at 70% 30%,rgba(255,255,255,.28),rgba(0,0,0,.25))"></div>
</body></html>`;
}

export async function makeFixtures(browser: Browser) {
  fs.mkdirSync(FIX, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 1.5 });
  const shot = async (html: string, file: string, full = false) => {
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    if (full) await page.screenshot({ path: path.join(FIX, file) });
    else await page.locator("#doc").screenshot({ path: path.join(FIX, file) });
  };
  await shot(cashMemoHtml, "cash-memo.png");
  await shot(esewaHtml, "esewa.png");
  await shot(supplierInvoiceHtml, "supplier-invoice.png");
  await page.setViewportSize({ width: 900, height: 900 });
  await shot(photoWrap(cashMemoHtml.replace(/^<html><body[^>]*>/, "").replace(/<\/body><\/html>$/, "")), "cash-memo-photo.png", true);

  // Text PDF of the supplier invoice, and an image-only ("scanned") PDF of the cash memo.
  await page.setContent(supplierInvoiceHtml);
  await page.pdf({ path: path.join(FIX, "supplier-invoice.pdf"), format: "A4", printBackground: true });
  const b64 = fs.readFileSync(path.join(FIX, "cash-memo.png")).toString("base64");
  await page.setContent(`<html><body style="margin:0"><img src="data:image/png;base64,${b64}" style="width:700px"></body></html>`);
  await page.pdf({ path: path.join(FIX, "scanned-memo.pdf"), format: "A4" });
  await page.close();

  // Voice note (macOS say + afconvert).
  const aiff = path.join(FIX, "voice.aiff");
  const m4a = path.join(FIX, "voice.m4a");
  execFileSync("say", ["-o", aiff, "Ram Sharma lai dui wata shirt char hajar ma becheko, ek hajar diyo"]);
  execFileSync("afconvert", ["-f", "m4af", "-d", "aac", aiff, m4a]);
  console.log("fixtures written to", FIX, fs.readdirSync(FIX));
}
