import { IconFileDescription } from "@tabler/icons-react";
import { BillForm } from "@/components/forms/bill-form";
import { AskAiButton, PageHeader } from "@/components/shell";
import { listCustomers } from "@/lib/services/customers";
import { listProducts } from "@/lib/services/products";
import { makeT } from "@/lib/i18n";
import { requireUser } from "@/lib/session";

export const metadata = { title: "New quotation" };

export default async function NewQuotationPage(props: PageProps<"/quotations/new">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const sp = await props.searchParams;
  const customers = listCustomers(user.shopId).map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance }));
  const products = listProducts(user.shopId).map((p) => ({ id: p.id, name: p.name, aliases: p.aliases, sell_price: p.sell_price, stock: p.stock, unit: p.unit, pack_unit: p.pack_unit, pack_size: p.pack_size }));
  return (
    <>
      <PageHeader title={t("New quotation")} breadcrumb={{ label: t("Quotations"), href: "/quotations" }} icon={<IconFileDescription size={16} />}>
        <AskAiButton label={t("Fill from text")} />
      </PageHeader>
      <div className="mx-auto max-w-4xl p-4 md:p-6">
        <BillForm mode="quotation" customers={customers} products={products} initialCustomerId={sp.customer ? Number(sp.customer) : null} />
      </div>
    </>
  );
}
