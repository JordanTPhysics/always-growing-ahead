import {
  SESSION_TTL_SECONDS,
  type StoredLocale,
} from "@/lib/analytics/journey/constants";
import { isClickName } from "@/lib/analytics/journey/clicks";
import { classifyPath } from "@/lib/analytics/journey/page-key";
import { clampEventTime, isSessionOpen, nextSegment } from "@/lib/analytics/journey/metrics";
import { hashSessionToken, isSessionToken, newSessionToken } from "@/lib/analytics/journey/session-token";
import {
  createLiveSession,
  findLiveSession,
  insertLiveEvent,
  sessionAllowsEngaged,
  touchLiveSession,
} from "@/lib/db/repositories/journey-analytics";

export class JourneyRejected extends Error {
  constructor() {
    super("rejected");
    this.name = "JourneyRejected";
  }
}

export type IngestInput = {
  eventId: string;
  type: "page_view" | "engaged" | "click";
  path: string;
  missing: boolean;
  clickName?: string;
  clientTime?: number;
  signedIn: boolean;
  now: Date;
  sessionCookie: string | null;
};

export type IngestResult = {
  setVisit: string | null;
  clearVisit: boolean;
};

function expiresAt(now: Date): Date {
  return new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
}

export async function ingestJourneyEvent(input: IngestInput): Promise<IngestResult> {
  const classified = classifyPath(input.path, input.missing);
  if (classified.action === "drop") return { setVisit: null, clearVisit: false };
  if (input.type === "click" && !isClickName(input.clickName ?? "")) {
    throw new JourneyRejected();
  }

  const pageKey = classified.key;
  const locale: StoredLocale = classified.locale;
  const now = input.now;
  const token = isSessionToken(input.sessionCookie) ? input.sessionCookie : null;
  const existing = token ? await findLiveSession(hashSessionToken(token)) : null;
  const open = existing != null && isSessionOpen(existing.expiresAt.getTime(), now.getTime());

  if (!open) {
    if (input.type !== "page_view") {
      return { setVisit: null, clearVisit: Boolean(token && existing && !open) };
    }
    const segment = nextSegment("guest", { signedIn: input.signedIn, signedUp: false });
    const fresh = newSessionToken();
    const sessionId = await createLiveSession({
      sessionHash: hashSessionToken(fresh),
      segment,
      locale,
      now,
      expiresAt: expiresAt(now),
    });
    await insertLiveEvent({
      id: input.eventId,
      sessionId,
      type: "page_view",
      pageKey,
      clickName: null,
      eventAt: now,
      receivedAt: now,
    });
    return { setVisit: fresh, clearVisit: false };
  }

  const segment = nextSegment(existing.segment, {
    signedIn: input.signedIn,
    signedUp: false,
  });
  const stillOpen = await touchLiveSession({
    id: existing.id,
    segment,
    now,
    expiresAt: expiresAt(now),
  });
  if (!stillOpen) {
    return ingestJourneyEvent({ ...input, sessionCookie: null });
  }

  if (input.type === "engaged") {
    const allowed = await sessionAllowsEngaged(existing.id);
    if (!allowed) return { setVisit: token, clearVisit: false };
  }

  const eventAt = new Date(
    clampEventTime(input.clientTime, now.getTime(), existing.startedAt.getTime())
  );
  await insertLiveEvent({
    id: input.eventId,
    sessionId: existing.id,
    type: input.type,
    pageKey: input.type === "engaged" ? null : pageKey,
    clickName: input.type === "click" ? (input.clickName ?? null) : null,
    eventAt,
    receivedAt: now,
  });
  return { setVisit: token, clearVisit: false };
}
