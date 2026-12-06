"use client";

import { usePathname } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";

export function MainShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const isEducationHub = pathname === "/education";
  const isShortsFeed = pathname === "/education/short-videos";
  const isAuthPanel = pathname === "/sign-in" || pathname === "/sign-up";
  const isAnalytics = pathname === "/admin/analytics";

  return (
    <main
      className={cn(
        "mx-auto w-full flex-1 px-4 py-8 sm:px-6",
        isHome && "md:w-[80vw] md:max-w-[80vw]",
        isAnalytics && "w-[90%] max-w-[90%]",
        isEducationHub && "max-w-none lg:flex lg:flex-col",
        !isHome && !isEducationHub && !isShortsFeed && !isAnalytics && "max-w-5xl",
        isAuthPanel && "flex flex-col overflow-x-hidden max-lg:py-4",
        isShortsFeed && "max-w-none overflow-hidden p-0 sm:px-0 sm:py-0"
      )}
    >
      {children}
    </main>
  );
}
