import { cookies } from "next/headers";
import { after } from "next/server";
import {
  CHOICE_COOKIE,
  SESSION_TTL_SECONDS,
  VISIT_COOKIE,
} from "@/lib/analytics/journey/constants";
import { trackingEnabled } from "@/lib/analytics/journey/cookies";
import {
  hashSessionToken,
  isSessionToken,
  signupEventId,
} from "@/lib/analytics/journey/session-token";
import { recordSignupOnSession } from "@/lib/db/repositories/journey-analytics";

/** Server-only. A failed write must not affect account creation. */
export async function recordJourneySignup(): Promise<void> {
  try {
    if (!trackingEnabled()) return;
    const jar = await cookies();
    if (jar.get(CHOICE_COOKIE)?.value === "off") return;
    const { auth } = await import("@/auth");
    const session = await auth();
    if (session?.user?.role === "admin") return;
    const token = jar.get(VISIT_COOKIE)?.value;
    if (!isSessionToken(token)) return;
    const now = new Date();
    const sessionHash = hashSessionToken(token);
    await recordSignupOnSession({
      sessionHash,
      eventId: signupEventId(sessionHash),
      now,
      expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000),
    });
  } catch {
    console.error("journey analytics failed");
  }
}

export function scheduleJourneySignup(): void {
  try {
    after(() => {
      void recordJourneySignup();
    });
  } catch {
    void recordJourneySignup();
  }
}
