"use client";

import { useState, useTransition } from "react";
import { loginAction, setupAction } from "@/app/actions";
import { Button, Field, Input } from "@/components/ui";

function isRedirect(error: unknown) {
  return !!error && typeof error === "object" && "digest" in error && String((error as { digest: string }).digest).startsWith("NEXT_REDIRECT");
}

export function AuthForm({ mode }: { mode: "login" | "setup" }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
        setError(null);
        start(async () => {
          try {
            const result =
              mode === "login"
                ? await loginAction({ phone: data.phone, password: data.password })
                : await setupAction({ shopName: data.shopName, ownerName: data.ownerName, phone: data.phone, password: data.password });
            if (result && !result.ok) setError(result.error);
          } catch (e) {
            if (isRedirect(e)) throw e;
            setError("Network problem. Try again.");
          }
        });
      }}
    >
      {mode === "setup" ? (
        <>
          <Field label="Shop name">
            <Input name="shopName" required placeholder="e.g. Sharma Kirana Pasal" autoFocus />
          </Field>
          <Field label="Your name">
            <Input name="ownerName" required placeholder="e.g. Ram Sharma" />
          </Field>
        </>
      ) : null}
      <Field label="Mobile number">
        <Input name="phone" required inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" autoFocus={mode === "login"} />
      </Field>
      <Field label="Password" hint={mode === "setup" ? "At least 6 characters" : undefined}>
        <Input name="password" type="password" required minLength={mode === "setup" ? 6 : undefined} autoComplete={mode === "setup" ? "new-password" : "current-password"} />
      </Field>
      {error ? (
        <p role="alert" className="text-[12px] text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="mt-1">
        {pending ? "Please wait…" : mode === "login" ? "Log in" : "Start using Khata"}
      </Button>
    </form>
  );
}
