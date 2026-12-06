import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Source_Sans_3, Noto_Sans_Arabic } from "next/font/google";
import { activeLocales, isActiveLocale, locales } from "@/lib/i18n/locales";
import { SiteHeader } from "@/components/layout/site-header";
import { MainShell } from "@/components/layout/main-shell";
import { HashLink } from "@/components/layout/hash-link";
import { HashScroll } from "@/components/layout/hash-scroll";
import { Link } from "@/lib/i18n/navigation";
import { FaFacebook, FaInstagram, FaLinkedin, FaTiktok } from "react-icons/fa6";
import { IconGradients, iconFill } from "@/components/icons/icon-gradients";
import { AuthSessionProvider } from "@/components/auth/session-provider";
import { NativeBootstrap } from "@/components/native/native-bootstrap";
import { BrowserPushSync } from "@/components/notifications/browser-push";
import { LiveChatWidget } from "@/components/chat/live-chat-widget";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { VisitStats } from "@/components/analytics/visit-stats";
import { CHOICE_COOKIE } from "@/lib/analytics/journey/constants";
import { themeInitScript } from "@/lib/theme";
import "../globals.css";

const latin = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-latin",
  display: "swap",
});

const arabic = Noto_Sans_Arabic({
  subsets: ["arabic"],
  variable: "--font-arabic-face",
  display: "swap",
});

export const metadata: Metadata = {
  verification: {
    other: {
      "ahrefs-site-verification":
        "2eeff0bd2fb439b4875d203988a74dc5ab9134f3586474ccfc8ecd81b4ac8f9f",
    },
  },
};

export const runtime = "nodejs";

export function generateStaticParams() {
  return activeLocales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isActiveLocale(locale)) notFound();

  setRequestLocale(locale);
  const messages = await getMessages();
  const session = await auth();
  const meta = locales[locale];
  const choice = (await cookies()).get(CHOICE_COOKIE)?.value;
  const initialChoice = choice === "off" || choice === "shown" ? choice : null;

  return (
    <html
      lang={locale}
      dir={meta.dir}
      data-font={meta.font}
      className={`${latin.variable} ${arabic.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          async
          src="https://www.googletagmanager.com/gtag/js?id=G-3Z3502RET0"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-3Z3502RET0');`,
          }}
        />
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <IconGradients />
        <NextIntlClientProvider messages={messages}>
          <AuthSessionProvider>
            <VisitStats initialChoice={initialChoice}>
            <NativeBootstrap />
            <BrowserPushSync />
            <HashScroll />
            <SiteHeader
              locale={locale}
              user={
                session?.user
                  ? {
                      email: session.user.email,
                      tier: session.user.tier,
                      role: session.user.role,
                    }
                  : null
              }
            />
            <MainShell>{children}</MainShell>
            <LiveChatWidget role={session?.user?.role} />
            <footer className="border-t border-border bg-surface px-4 py-6 text-center text-sm text-muted">
              <div className="mb-3 flex items-center justify-center gap-4">
                <Link href="https://www.facebook.com/people/A-G-A-%D8%A6%D8%A7%DA%AF%D8%A7/61595232638680/" aria-label="Facebook" className="hover:opacity-80">
                  <FaFacebook size={30} aria-hidden style={iconFill.facebook} />
                </Link>
                <Link href="/" aria-label="Instagram" className="hover:opacity-80">
                  <FaInstagram size={30} aria-hidden style={iconFill.instagram} />
                </Link>
                <Link href="/" aria-label="LinkedIn" className="hover:opacity-80">
                  <FaLinkedin size={30} aria-hidden style={iconFill.linkedin} />
                </Link>
                <Link href="/" aria-label="TikTok" className="hover:opacity-80">
                  <FaTiktok size={30} aria-hidden style={iconFill.tiktok} />
                </Link>
              </div>
              AGA · UK ·{" "}
              <HashLink href="/#privacy" className="underline hover:text-text">
                Privacy
              </HashLink>
            </footer>
            </VisitStats>
          </AuthSessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
