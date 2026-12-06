import { LOCALES, type JourneyLocale, type StoredLocale } from "@/lib/analytics/journey/constants";

const EXACT = new Set([
  "/jobs",
  "/workers",
  "/education",
  "/marketplace",
  "/search",
  "/pricing",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/billing",
  "/notifications",
  "/worker/profile",
  "/employer/profile",
  "/employer/jobs",
  "/employer/jobs/new",
  "/employer/jobs/bulk",
]);

const EDUCATION = new Set(["short-videos", "courses", "pdf"]);

export type ClassifiedPath =
  | { action: "drop" }
  | { action: "page"; key: string; locale: StoredLocale }
  | { action: "unknown"; key: string; locale: StoredLocale }
  | { action: "missing"; key: string; locale: StoredLocale };

function stripToPath(input: string): string {
  const noHash = input.split("#")[0] ?? "";
  const noQuery = noHash.split("?")[0] ?? "";
  let path = noQuery.trim();
  if (!path.startsWith("/")) path = `/${path}`;
  try {
    path = decodeURIComponent(path);
  } catch {
    return "/";
  }
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

function splitLocale(path: string): { locale: JourneyLocale | null; rest: string } {
  const match = path.match(/^\/(en|ar|ckb)(\/.*)?$/);
  if (!match) return { locale: null, rest: path };
  const locale = match[1] as JourneyLocale;
  if (!LOCALES.includes(locale)) return { locale: null, rest: path };
  return { locale, rest: match[2] ?? "" };
}

function matchRest(rest: string): string | null {
  if (rest === "") return "";
  if (EXACT.has(rest)) return rest;
  if (/^\/jobs\/\d+$/.test(rest)) return "/jobs/[id]";
  if (/^\/workers\/\d+$/.test(rest)) return "/workers/[id]";
  if (/^\/employers\/\d+$/.test(rest)) return "/employers/[id]";
  if (/^\/employer\/jobs\/\d+\/edit$/.test(rest)) return "/employer/jobs/[id]/edit";
  const education = rest.match(/^\/education\/([^/]+)$/);
  if (education && EDUCATION.has(education[1])) return `/education/${education[1]}`;
  return null;
}

function isDropped(rest: string): boolean {
  return (
    rest === "/admin" ||
    rest.startsWith("/admin/") ||
    rest.startsWith("/api") ||
    rest.startsWith("/_next") ||
    rest.startsWith("/uploads")
  );
}

/**
 * Turn a browser path into a safe page key.
 * The raw path, query string, and hash are never returned.
 */
export function classifyPath(input: string, missing = false): ClassifiedPath {
  if (input.length > 300) {
    return { action: missing ? "missing" : "unknown", key: "/unknown", locale: "und" };
  }
  const path = stripToPath(input);
  if (
    path.startsWith("/api") ||
    path.startsWith("/_next") ||
    path.startsWith("/uploads")
  ) {
    return { action: "drop" };
  }
  const { locale, rest } = splitLocale(path);
  if (!locale) {
    return { action: "unknown", key: "/unknown", locale: "und" };
  }
  if (isDropped(rest)) return { action: "drop" };
  const suffix = matchRest(rest);
  if (suffix !== null) {
    const key = suffix === "" ? `/${locale}` : `/${locale}${suffix}`;
    return { action: "page", key, locale };
  }
  if (missing) {
    return { action: "missing", key: `/${locale}/404`, locale };
  }
  return { action: "unknown", key: `/${locale}/unknown`, locale };
}
