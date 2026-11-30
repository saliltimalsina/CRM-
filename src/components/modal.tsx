"use client";

import { IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "./i18n";
import { Button, IconButton } from "./ui";

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  // document.body only exists in the browser; a dialog opened by ?new=1 is first rendered on the server.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  useEffect(() => {
    if (!mounted) return;
    // A combobox inside the dialog uses Escape to close its own list; only close when nothing handled it.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    window.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea");
    first?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, mounted]);
  if (!mounted) return null;
  // Portalled to <body> so sticky headers' stacking contexts can't put floating buttons above the dialog.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t(title)}
        onMouseDown={(e) => e.stopPropagation()}
        className={`animate-fade-in flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line-2 bg-bg shadow-float sm:rounded-xl ${wide ? "sm:max-w-3xl" : "sm:max-w-md"}`}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line-2 px-4">
          <h2 className="font-semibold">{t(title)}</h2>
          <IconButton label={t("Close")} onClick={onClose}>
            <IconX size={16} />
          </IconButton>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function ModalButton({ label, title, icon, variant = "secondary", children, wide, size }: { label: ReactNode; title: string; icon?: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; children: (close: () => void) => ReactNode; wide?: boolean; size?: "sm" | "md" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>
        {icon}
        {label}
      </Button>
      {open ? (
        <Modal title={title} onClose={() => setOpen(false)} wide={wide}>
          {children(() => setOpen(false))}
        </Modal>
      ) : null}
    </>
  );
}

export function FormActions({ pending, submitLabel, onCancel, danger }: { pending: boolean; submitLabel: string; onCancel?: () => void; danger?: boolean }) {
  const t = useT();
  return (
    <div className="mt-2 flex justify-end gap-2">
      {onCancel ? (
        <Button onClick={onCancel} disabled={pending}>
          {t("Cancel")}
        </Button>
      ) : null}
      <Button type="submit" variant={danger ? "danger" : "primary"} disabled={pending}>
        {pending ? t("Saving…") : submitLabel}
      </Button>
    </div>
  );
}
