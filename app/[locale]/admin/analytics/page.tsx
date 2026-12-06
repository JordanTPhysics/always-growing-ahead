import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AdminVisitsPanel } from "@/components/admin/admin-visits-panel";
import { PageHeader } from "@/components/ui/forms";
import { PageSection } from "@/components/ui/card";
import { Link } from "@/lib/i18n/navigation";
import { isAdmin } from "@/lib/db/repositories/users";

export default async function AdminAnalyticsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await auth();
  if (!session?.user?.id || !(await isAdmin(Number(session.user.id)))) {
    redirect(`/${locale}`);
  }

  const t = await getTranslations("admin");

  return (
    <PageSection>
      <PageHeader
        title={t("analyticsTitle")}
        subtitle={t("analyticsSubtitle")}
        actions={
          <Link href="/admin" className="text-sm font-medium text-text underline">
            {t("backToAdmin")}
          </Link>
        }
      />
      <AdminVisitsPanel />
    </PageSection>
  );
}
