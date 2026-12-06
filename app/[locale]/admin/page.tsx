import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { PageHeader } from "@/components/ui/forms";
import { PageSection } from "@/components/ui/card";
import { isAdminTab } from "@/lib/admin/tabs";
import { Link } from "@/lib/i18n/navigation";
import { isAdmin } from "@/lib/db/repositories/users";

export default async function AdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const session = await auth();
  if (!session?.user?.id || !(await isAdmin(Number(session.user.id)))) {
    redirect(`/${locale}`);
  }

  const { tab } = await searchParams;
  if (tab === "visits") redirect(`/${locale}/admin/analytics`);
  const t = await getTranslations("admin");
  return (
    <PageSection>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <Link
            href="/admin/analytics"
            className="button-gradient inline-flex min-h-11 items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold [--button-border:var(--border)] [--button-fg:var(--button-outline-fg)] [--button-from:var(--button-outline-from)] [--button-to:var(--button-outline-to)]"
          >
            {t("openAnalytics")}
          </Link>
        }
      />
      <AdminDashboard initialTab={isAdminTab(tab) ? tab : "access"} />
    </PageSection>
  );
}
