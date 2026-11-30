import { aiAvailable } from "@/lib/ai/providers";
import { getShop } from "@/lib/services/shop";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const shop = getShop(user.shopId);
  return (
    <AppShell shopName={shop.name} userName={user.name} role={user.role} aiReady={aiAvailable()} lang={user.language}>
      {children}
    </AppShell>
  );
}
