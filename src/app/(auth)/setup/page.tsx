import { redirect } from "next/navigation";
import { hasAnyShop } from "@/lib/services/shop";
import { AuthForm } from "../auth-form";
import { Brand } from "../brand";

export const metadata = { title: "Set up your shop" };
export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (hasAnyShop()) redirect("/login");
  return (
    <div className="rounded-xl border border-line-2 bg-bg p-6 shadow-float">
      <Brand subtitle="Set up your shop in 30 seconds" />
      <AuthForm mode="setup" />
    </div>
  );
}
