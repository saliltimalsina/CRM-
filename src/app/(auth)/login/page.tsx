import { redirect } from "next/navigation";
import { hasAnyShop } from "@/lib/services/shop";
import { currentUser } from "@/lib/session";
import { AuthForm } from "../auth-form";
import { Brand } from "../brand";

export const metadata = { title: "Log in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  if (!hasAnyShop()) redirect("/setup");
  return (
    <div className="rounded-xl border border-line-2 bg-bg p-6 shadow-float">
      <Brand subtitle="Log in to your shop" />
      <AuthForm mode="login" />
      <p className="mt-4 text-center text-[12px] text-fg-3">
        Forgot your password? Ask the shop owner to set a new one in Settings → People.
      </p>
    </div>
  );
}
