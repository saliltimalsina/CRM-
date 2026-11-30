import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import { formatAmount, formatBS, formatAD, formatQty } from "./format";
import { getFile, readFileBytes } from "./services/files";
import type { Shop } from "./services/shop";

let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  const dir = path.join(process.cwd(), "assets", "fonts");
  Font.register({
    family: "Inter",
    fonts: [
      { src: path.join(dir, "Inter_400Regular.ttf"), fontWeight: 400 },
      { src: path.join(dir, "Inter_600SemiBold.ttf"), fontWeight: 600 },
    ],
  });
  // Devanagari names and notes need their own font; Inter has no Nepali glyphs.
  Font.register({
    family: "NotoDeva",
    fonts: [
      { src: path.join(dir, "NotoSansDevanagari_400Regular.ttf"), fontWeight: 400 },
      { src: path.join(dir, "NotoSansDevanagari_600SemiBold.ttf"), fontWeight: 600 },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

const hasDevanagari = (text: string | null | undefined) => !!text && /[ऀ-ॿ]/.test(text);
const fam = (text: string | null | undefined) => (hasDevanagari(text) ? "NotoDeva" : "Inter");

const styles = StyleSheet.create({
  page: { padding: 36, fontFamily: "Inter", fontSize: 9.5, color: "#333" },
  row: { flexDirection: "row" },
  shopName: { fontSize: 16, fontWeight: 600, color: "#111" },
  muted: { color: "#888" },
  title: { fontSize: 11, fontWeight: 600, letterSpacing: 1, color: "#1961ed" },
  box: { borderWidth: 1, borderColor: "#ebebeb", borderRadius: 4, padding: 10 },
  th: { fontSize: 8, color: "#888", fontWeight: 600, textTransform: "uppercase", paddingVertical: 6 },
  td: { paddingVertical: 6 },
  line: { borderBottomWidth: 1, borderBottomColor: "#f0f0f0" },
  right: { textAlign: "right" },
  totalLabel: { color: "#666" },
  grand: { fontSize: 12, fontWeight: 600, color: "#111" },
});

export type BillDoc = {
  kind: "INVOICE" | "QUOTATION";
  number: string;
  date: string;
  extraDateLabel?: string;
  extraDate?: string | null;
  customerName: string | null;
  customerPhone: string | null;
  items: { name: string; qty: number; unitPrice: number; discount: number; amount: number; unit?: string | null }[];
  subtotal: number;
  discount: number;
  total: number;
  paid?: number;
  returned?: number;
  due?: number;
  note?: string | null;
  status?: string;
};

function Money({ value, style }: { value: number; style?: Style | Style[] }) {
  return <Text style={style}>Rs {formatAmount(value)}</Text>;
}

function BillDocument({ shop, bill, qr }: { shop: Shop; bill: BillDoc; qr: Buffer | null }) {
  const cols = { n: "6%", item: "44%", qty: "12%", rate: "18%", amount: "20%" };
  return (
    <Document title={`${bill.kind === "INVOICE" ? "Bill" : "Quotation"} ${bill.number}`} author={shop.name}>
      <Page size="A5" style={styles.page}>
        <View style={[styles.row, { justifyContent: "space-between", marginBottom: 18 }]}>
          <View style={{ maxWidth: "60%" }}>
            <Text style={[styles.shopName, { fontFamily: fam(shop.name) }]}>{shop.name}</Text>
            {shop.address ? <Text style={[styles.muted, { fontFamily: fam(shop.address), marginTop: 2 }]}>{shop.address}</Text> : null}
            {shop.phone ? <Text style={styles.muted}>Phone: {shop.phone}</Text> : null}
            {shop.pan_vat_no ? <Text style={styles.muted}>PAN/VAT: {shop.pan_vat_no}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={styles.title}>{bill.kind === "INVOICE" ? "BILL / ESTIMATE" : "QUOTATION"}</Text>
            <Text style={{ fontWeight: 600, marginTop: 4 }}>{bill.number}</Text>
            <Text style={styles.muted}>{formatAD(bill.date, true)}</Text>
            <Text style={styles.muted}>{formatBS(bill.date)} BS</Text>
          </View>
        </View>

        <View style={[styles.box, styles.row, { justifyContent: "space-between", marginBottom: 14 }]}>
          <View>
            <Text style={[styles.muted, { fontSize: 8 }]}>{bill.kind === "INVOICE" ? "BILLED TO" : "PREPARED FOR"}</Text>
            <Text style={{ fontWeight: 600, marginTop: 2, fontFamily: fam(bill.customerName) }}>{bill.customerName ?? "Walk-in customer"}</Text>
            {bill.customerPhone ? <Text style={styles.muted}>{bill.customerPhone}</Text> : null}
          </View>
          {bill.extraDate ? (
            <View style={{ alignItems: "flex-end" }}>
              <Text style={[styles.muted, { fontSize: 8 }]}>{bill.extraDateLabel?.toUpperCase()}</Text>
              <Text style={{ marginTop: 2 }}>{formatAD(bill.extraDate, true)}</Text>
            </View>
          ) : null}
        </View>

        <View style={[styles.row, styles.line]}>
          <Text style={[styles.th, { width: cols.n }]}>#</Text>
          <Text style={[styles.th, { width: cols.item }]}>Item</Text>
          <Text style={[styles.th, styles.right, { width: cols.qty }]}>Qty</Text>
          <Text style={[styles.th, styles.right, { width: cols.rate }]}>Rate</Text>
          <Text style={[styles.th, styles.right, { width: cols.amount }]}>Amount</Text>
        </View>
        {bill.items.map((item, index) => (
          <View key={index} style={[styles.row, styles.line]} wrap={false}>
            <Text style={[styles.td, styles.muted, { width: cols.n }]}>{index + 1}</Text>
            <View style={[styles.td, { width: cols.item }]}>
              <Text style={{ fontFamily: fam(item.name) }}>{item.name}</Text>
              {item.discount ? <Text style={[styles.muted, { fontSize: 8 }]}>Discount Rs {formatAmount(item.discount)}</Text> : null}
            </View>
            <Text style={[styles.td, styles.right, { width: cols.qty }]}>
              {formatQty(item.qty)}
              {item.unit && item.unit !== "pcs" ? ` ${item.unit}` : ""}
            </Text>
            <Money value={item.unitPrice} style={[styles.td, styles.right, { width: cols.rate }]} />
            <Money value={item.amount} style={[styles.td, styles.right, { width: cols.amount }]} />
          </View>
        ))}

        <View style={[styles.row, { justifyContent: "space-between", marginTop: 12 }]}>
          <View style={{ width: "45%" }}>
            {qr ? (
              <View style={{ alignItems: "flex-start" }}>
                {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop */}
                <Image src={qr} style={{ width: 84, height: 84 }} />
                <Text style={[styles.muted, { fontSize: 8, marginTop: 2 }]}>Scan to pay</Text>
              </View>
            ) : null}
          </View>
          <View style={{ width: "50%" }}>
            {bill.discount ? (
              <>
                <View style={[styles.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
                  <Text style={styles.totalLabel}>Subtotal</Text>
                  <Money value={bill.subtotal} />
                </View>
                <View style={[styles.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
                  <Text style={styles.totalLabel}>Discount</Text>
                  <Text>- Rs {formatAmount(bill.discount)}</Text>
                </View>
              </>
            ) : null}
            <View style={[styles.row, { justifyContent: "space-between", paddingVertical: 4, borderTopWidth: 1, borderTopColor: "#ebebeb", marginTop: 2 }]}>
              <Text style={styles.grand}>Total</Text>
              <Money value={bill.total} style={styles.grand} />
            </View>
            {bill.kind === "INVOICE" && bill.returned ? (
              <View style={[styles.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
                <Text style={styles.totalLabel}>Returned</Text>
                <Text>- Rs {formatAmount(bill.returned)}</Text>
              </View>
            ) : null}
            {bill.kind === "INVOICE" && bill.paid !== undefined ? (
              <View style={[styles.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
                <Text style={styles.totalLabel}>Paid</Text>
                <Money value={bill.paid} />
              </View>
            ) : null}
            {bill.kind === "INVOICE" && bill.due !== undefined && bill.due > 0 ? (
              <View style={[styles.row, { justifyContent: "space-between", paddingVertical: 2 }]}>
                <Text style={{ fontWeight: 600, color: "#e5484d" }}>Remaining</Text>
                <Money value={bill.due} style={{ fontWeight: 600, color: "#e5484d" }} />
              </View>
            ) : null}
          </View>
        </View>

        {bill.note ? <Text style={[styles.muted, { marginTop: 14, fontFamily: fam(bill.note) }]}>Note: {bill.note}</Text> : null}
        <Text style={[styles.muted, { position: "absolute", bottom: 24, left: 36, right: 36, textAlign: "center", fontSize: 8, fontFamily: fam(shop.bill_footer) }]}>
          {shop.bill_footer || (bill.kind === "INVOICE" ? "Thank you for shopping with us! · Dhanyabad!" : "Prices valid until the date shown above.")}
        </Text>
      </Page>
    </Document>
  );
}

export async function renderBillPdf(shop: Shop, bill: BillDoc) {
  registerFonts();
  let qr: Buffer | null = null;
  if (shop.payment_qr_file_id) {
    const file = getFile(shop.id, shop.payment_qr_file_id);
    if (file && (file.mime === "image/png" || file.mime === "image/jpeg")) qr = readFileBytes(file);
  }
  return renderToBuffer(<BillDocument shop={shop} bill={bill} qr={qr} />);
}
