import {
  JOURNEY_STEP_CAP,
  SIGNED_UP_MARKER,
  type JourneySegment,
} from "@/lib/analytics/journey/constants";

export type JourneyEventKind = "page_view" | "engaged" | "click" | "signup_completed";

export type JourneyEventInput = {
  id: string;
  type: JourneyEventKind;
  pageKey: string | null;
  clickName: string | null;
  eventAt: number;
};

export type BuiltJourney = {
  route: string;
  truncated: boolean;
  distinctPages: number;
  hasEngaged: boolean;
  hasClick: boolean;
  hasSignup: boolean;
  landingPage: string | null;
  views: Map<string, number>;
  pagesVisited: Set<string>;
  clicks: Map<string, { page: string; element: string; clicks: number }>;
};

export function dedupeEvents<T extends { id: string }>(events: T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    unique.push(event);
  }
  return unique;
}

export function buildJourney(events: JourneyEventInput[]): BuiltJourney {
  const sorted = dedupeEvents(events).sort((a, b) => {
    if (a.eventAt !== b.eventAt) return a.eventAt - b.eventAt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const steps: string[] = [];
  let truncated = false;
  const distinct = new Set<string>();
  let hasEngaged = false;
  let hasClick = false;
  let hasSignup = false;
  const views = new Map<string, number>();
  const pagesVisited = new Set<string>();
  const clicks = new Map<string, { page: string; element: string; clicks: number }>();

  function pushStep(step: string) {
    if (steps.length >= JOURNEY_STEP_CAP) {
      truncated = true;
      return;
    }
    steps.push(step);
  }

  for (const event of sorted) {
    if (event.type === "page_view" && event.pageKey) {
      views.set(event.pageKey, (views.get(event.pageKey) ?? 0) + 1);
      pagesVisited.add(event.pageKey);
      distinct.add(event.pageKey);
      if (steps[steps.length - 1] !== event.pageKey) pushStep(event.pageKey);
      continue;
    }
    if (event.type === "engaged") {
      hasEngaged = true;
      continue;
    }
    if (event.type === "click" && event.pageKey && event.clickName) {
      hasClick = true;
      const key = `${event.pageKey}\0${event.clickName}`;
      const current = clicks.get(key);
      if (current) current.clicks += 1;
      else clicks.set(key, { page: event.pageKey, element: event.clickName, clicks: 1 });
      continue;
    }
    if (event.type === "signup_completed") {
      hasSignup = true;
      if (steps[steps.length - 1] !== SIGNED_UP_MARKER) pushStep(SIGNED_UP_MARKER);
    }
  }

  const landingPage = steps.find((step) => step !== SIGNED_UP_MARKER) ?? null;
  return {
    route: steps.join(" > "),
    truncated,
    distinctPages: distinct.size,
    hasEngaged,
    hasClick,
    hasSignup,
    landingPage,
    views,
    pagesVisited,
    clicks,
  };
}

export function isBounce(input: {
  segment: JourneySegment;
  distinctPages: number;
  hasEngaged: boolean;
  hasClick: boolean;
  hasSignup: boolean;
}): boolean {
  if (input.segment === "new_signup" || input.hasSignup) return false;
  if (input.distinctPages !== 1) return false;
  if (input.hasEngaged || input.hasClick) return false;
  return true;
}

export function nextSegment(
  current: JourneySegment,
  input: { signedIn: boolean; signedUp: boolean }
): JourneySegment {
  if (current === "new_signup" || input.signedUp) return "new_signup";
  if (current === "account_holder" || input.signedIn) return "account_holder";
  return "guest";
}

/** Bound a client clock against the server. Large skew uses the server time. */
export function clampEventTime(
  clientMs: number | undefined,
  serverNow: number,
  sessionStart: number
): number {
  if (clientMs == null || !Number.isFinite(clientMs)) return serverNow;
  if (Math.abs(clientMs - serverNow) > 2 * 60 * 1000) return serverNow;
  return Math.min(Math.max(clientMs, sessionStart), serverNow + 2000);
}

export function exitPage(route: string): string | null {
  const steps = route
    .split(" > ")
    .map((step) => step.trim())
    .filter((step) => step.length > 0 && step !== SIGNED_UP_MARKER);
  return steps[steps.length - 1] ?? null;
}

export function rate(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return numerator / denominator;
}

export type VisibleClock = {
  accumulatedMs: number;
  runningSince: number | null;
};

export function tickVisible(clock: VisibleClock, now: number, visible: boolean): VisibleClock {
  let accumulatedMs = clock.accumulatedMs;
  if (clock.runningSince != null) {
    accumulatedMs += Math.max(0, now - clock.runningSince);
  }
  return { accumulatedMs, runningSince: visible ? now : null };
}

export function visibleElapsed(clock: VisibleClock, now: number): number {
  if (clock.runningSince == null) return clock.accumulatedMs;
  return clock.accumulatedMs + Math.max(0, now - clock.runningSince);
}

export function isSessionOpen(expiresAt: number, now: number): boolean {
  return expiresAt > now;
}
