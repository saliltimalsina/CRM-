"use client";

import { IconArrowBackUp, IconBan, IconCash, IconEdit, IconKey, IconPlus, IconReceipt, IconTruck, IconUserPlus } from "@tabler/icons-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { PickProduct } from "./forms/bill-form";
import { PurchaseForm } from "./forms/purchase-form";
import {
  ConvertQuotationForm,
  CustomerForm,
  CustomerPaymentForm,
  ExpenseForm,
  PasswordForm,
  ProductForm,
  ResetPasswordForm,
  ReturnForm,
  SalePaymentForm,
  StaffForm,
  VoidSaleForm,
  type CustomerValues,
  type ProductValues,
} from "./forms/simple-forms";
import { Modal } from "./modal";
import { useT } from "./i18n";
import { Button } from "./ui";

// Opens from a button, or automatically when the URL has ?new=1 (used by ⌘K "New …").
function useModal(autoKey?: string) {
  const params = useSearchParams();
  const pathname = usePathname();
  const [open, setOpen] = useState(autoKey ? params.get("new") === "1" : false);
  const close = () => {
    setOpen(false);
    // Drop ?new=1 without a router navigation, which would cancel a redirect to the new record.
    if (autoKey && params.get("new")) window.history.replaceState(null, "", pathname);
  };
  return { open, setOpen, close };
}

function Trigger({ label, icon, variant = "secondary", onClick, size }: { label: string; icon?: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; onClick: () => void; size?: "sm" | "md" }) {
  const t = useT();
  return (
    <Button variant={variant} onClick={onClick} size={size}>
      {icon}
      {t(label)}
    </Button>
  );
}

export function NewCustomerButton() {
  const m = useModal("customer");
  return (
    <>
      <Trigger label="New customer" icon={<IconUserPlus size={15} />} variant="primary" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="New customer" onClose={m.close}>
          <CustomerForm onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function EditCustomerButton({ customer }: { customer: CustomerValues }) {
  const t = useT();
  const m = useModal();
  return (
    <>
      <Trigger label="Edit" icon={<IconEdit size={15} />} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title={t("Edit {name}", { name: customer.name ?? "" })} onClose={m.close}>
          <CustomerForm initial={customer} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function ReceivePaymentButton({ customerId, balance, name, variant = "primary" }: { customerId: number; balance: number; name: string; variant?: "primary" | "secondary" }) {
  const t = useT();
  const m = useModal();
  return (
    <>
      <Trigger label="Receive payment" icon={<IconCash size={15} />} variant={variant} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title={t("Payment from {name}", { name })} onClose={m.close}>
          <CustomerPaymentForm customerId={customerId} balance={balance} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function SalePaymentButton({ saleId, due }: { saleId: number; due: number }) {
  const m = useModal();
  return (
    <>
      <Trigger label="Add payment" icon={<IconCash size={15} />} variant="primary" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Add payment" onClose={m.close}>
          <SalePaymentForm saleId={saleId} due={due} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function ReturnButton({ saleId, items, canRefund, walkIn }: { saleId: number; items: { id: number; name: string; qty: number; returned_qty: number }[]; canRefund: boolean; walkIn: boolean }) {
  const m = useModal();
  return (
    <>
      <Trigger label="Return items" icon={<IconArrowBackUp size={15} />} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Return items" onClose={m.close}>
          <ReturnForm saleId={saleId} items={items} canRefund={canRefund} walkIn={walkIn} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function VoidSaleButton({ saleId }: { saleId: number }) {
  const m = useModal();
  return (
    <>
      <Trigger label="Cancel bill" icon={<IconBan size={15} />} variant="danger" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Cancel this bill?" onClose={m.close}>
          <VoidSaleForm saleId={saleId} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function NewProductButton({ showCost }: { showCost: boolean }) {
  const m = useModal("product");
  return (
    <>
      <Trigger label="New product" icon={<IconPlus size={15} />} variant="primary" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="New product" onClose={m.close}>
          <ProductForm onDone={m.close} showCost={showCost} />
        </Modal>
      ) : null}
    </>
  );
}

export function EditProductButton({ product, showCost }: { product: ProductValues; showCost: boolean }) {
  const t = useT();
  const m = useModal();
  return (
    <>
      <Trigger label="Edit" icon={<IconEdit size={15} />} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title={t("Edit {name}", { name: product.name ?? "" })} onClose={m.close}>
          <ProductForm initial={product} onDone={m.close} showCost={showCost} />
        </Modal>
      ) : null}
    </>
  );
}

export function NewPurchaseButton({ products, suppliers }: { products: (PickProduct & { cost_price: number })[]; suppliers: string[] }) {
  const m = useModal();
  return (
    <>
      <Trigger label="Buy stock" icon={<IconTruck size={15} />} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Stock purchase" onClose={m.close} wide>
          <PurchaseForm products={products} suppliers={suppliers} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function NewExpenseButton({ categories }: { categories: string[] }) {
  const m = useModal("expense");
  return (
    <>
      <Trigger label="New expense" icon={<IconPlus size={15} />} variant="primary" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="New expense" onClose={m.close}>
          <ExpenseForm categories={categories} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function ConvertQuotationButton({ id, total }: { id: number; total: number }) {
  const m = useModal();
  return (
    <>
      <Trigger label="Convert to sale" icon={<IconReceipt size={15} />} variant="primary" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Convert to sale" onClose={m.close}>
          <ConvertQuotationForm id={id} total={total} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function AddStaffButton() {
  const m = useModal();
  return (
    <>
      <Trigger label="Add person" icon={<IconUserPlus size={15} />} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Add a person" onClose={m.close}>
          <StaffForm onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function ResetPasswordButton({ userId, name }: { userId: number; name: string }) {
  const t = useT();
  const m = useModal();
  return (
    <>
      <Trigger label="Reset password" size="sm" onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title={t("New password for {name}", { name })} onClose={m.close}>
          <ResetPasswordForm userId={userId} onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}

export function ChangePasswordButton() {
  const m = useModal();
  return (
    <>
      <Trigger label="Change password" icon={<IconKey size={15} />} onClick={() => m.setOpen(true)} />
      {m.open ? (
        <Modal title="Change password" onClose={m.close}>
          <PasswordForm onDone={m.close} />
        </Modal>
      ) : null}
    </>
  );
}
