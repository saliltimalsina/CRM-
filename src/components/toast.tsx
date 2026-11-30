"use client";

import { IconAlertCircle, IconCircleCheck, IconX } from "@tabler/icons-react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type Toast = { id: number; tone: "success" | "error"; text: string };
const ToastContext = createContext<(tone: Toast["tone"], text: string) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, tone, text }]);
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), tone === "error" ? 6000 : 3000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className="animate-fade-in pointer-events-auto flex max-w-[90vw] items-center gap-2 rounded-lg border border-line-2 bg-bg px-3 py-2 text-[13px] shadow-float"
          >
            {toast.tone === "success" ? <IconCircleCheck size={16} className="shrink-0 text-success" /> : <IconAlertCircle size={16} className="shrink-0 text-danger" />}
            <span>{toast.text}</span>
            <button className="text-fg-3 hover:text-fg" aria-label="Dismiss" onClick={() => setToasts((c) => c.filter((t) => t.id !== toast.id))}>
              <IconX size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
