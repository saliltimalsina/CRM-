import { IconHistory } from "@tabler/icons-react";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { PageHeader } from "@/components/shell";
import { Card } from "@/components/ui";
import { activityFeed } from "@/lib/services/reports";
import { makeT } from "@/lib/i18n";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Activity" };

export default async function ActivityPage(props: PageProps<"/activity">) {
  const user = await requireUser();
  const t = makeT(user.language);
  const sp = await props.searchParams;
  const before = Number(sp.before) || undefined;
  const rows = activityFeed(user.shopId, { limit: 100, before });
  return (
    <>
      <PageHeader title={t("Activity")} icon={<IconHistory size={16} />} />
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <p className="mb-3 text-fg-3">{t("Everything that happened in your shop, newest first. Records made with AI are marked.")}</p>
        <Card className="p-4">
          <ActivityList rows={rows} />
        </Card>
        {rows.length === 100 ? (
          <div className="mt-3 text-center">
            <Link href={`/activity?before=${rows[rows.length - 1].id}`} className="text-accent hover:underline">
              Older activity →
            </Link>
          </div>
        ) : null}
      </div>
    </>
  );
}
