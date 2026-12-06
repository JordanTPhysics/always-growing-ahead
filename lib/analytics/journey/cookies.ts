import {
  CHOICE_OFF_SECONDS,
  CHOICE_SHOWN_SECONDS,
  SESSION_TTL_SECONDS,
} from "@/lib/analytics/journey/constants";

export function trackingEnabled(): boolean {
  return (
    process.env.NODE_ENV === "production" || process.env.JOURNEY_ANALYTICS_TEST === "1"
  );
}

export function cookieBase() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}

export function visitCookie() {
  return { ...cookieBase(), maxAge: SESSION_TTL_SECONDS };
}

export function clearCookie() {
  return { ...cookieBase(), maxAge: 0 };
}

export function choiceCookie(action: "off" | "shown") {
  return {
    ...cookieBase(),
    maxAge: action === "off" ? CHOICE_OFF_SECONDS : CHOICE_SHOWN_SECONDS,
  };
}
