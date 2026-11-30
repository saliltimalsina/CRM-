"use client";

import { useEffect } from "react";

// Bluetooth thermal printers on Android print through the browser's print screen (via the printer's own app or RawBT).
export function PrintButton({ auto, label }: { auto: boolean; label: string }) {
  useEffect(() => {
    if (auto) window.print();
  }, [auto]);
  return (
    <button type="button" onClick={() => window.print()} className="h-10 rounded-md bg-accent px-4 font-medium text-white">
      {label}
    </button>
  );
}
