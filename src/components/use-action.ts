"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions";
import { useToast } from "./toast";

// Runs a server action, shows its message, and follows its link.
export function useAction() {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run<T = unknown>(action: () => Promise<ActionResult<T>> | Promise<ActionResult<unknown>>, options: { onSuccess?: (result: ActionResult<unknown> & { ok: true }) => void; navigate?: boolean } = {}) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          setError(result.error);
          toast("error", result.error);
          return;
        }
        if (result.message) toast("success", result.message);
        // Navigate before onSuccess: onSuccess often closes the modal that owns this hook.
        if (result.href && options.navigate !== false) router.push(result.href);
        else router.refresh();
        options.onSuccess?.(result);
      } catch (e) {
        // Next's redirect() surfaces as a thrown control-flow error; let it through.
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
        const message = "Network problem. Check your connection and try again.";
        setError(message);
        toast("error", message);
      }
    });
  }

  return { run, pending, error, setError };
}
