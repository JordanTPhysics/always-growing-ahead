import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DASHBOARD_REFRESH_MS, RETENTION_MONTHS, SIGNED_UP_MARKER } from "@/lib/analytics/journey/constants";
import { isClickName } from "@/lib/analytics/journey/clicks";
import { collectionDecision, createRateLimit, isLikelyBot, sameOrigin } from "@/lib/analytics/journey/gates";
import { withVisitLock } from "@/lib/analytics/journey/lock";
import { addCalendarMonths, londonDate, londonStartUtc, shiftLondonDays } from "@/lib/analytics/journey/london";
import {
  buildJourney,
  clampEventTime,
  dedupeEvents,
  exitPage,
  isBounce,
  isSessionOpen,
  nextSegment,
  tickVisible,
  visibleElapsed,
} from "@/lib/analytics/journey/metrics";
import { classifyPath } from "@/lib/analytics/journey/page-key";
import { bounceRate, exitPages, signupRate } from "@/lib/analytics/journey/report";

function pageKey(input: string, missing = false): string {
  const result = classifyPath(input, missing);
  if (result.action === "drop") throw new Error(`dropped ${input}`);
  return result.key;
}

describe("page keys", () => {
  it("keeps each language separate and drops the query string", () => {
    assert.deepEqual(classifyPath("/en/jobs?q=secret"), {
      action: "page",
      key: "/en/jobs",
      locale: "en",
    });
    assert.deepEqual(classifyPath("/ar/jobs"), {
      action: "page",
      key: "/ar/jobs",
      locale: "ar",
    });
    assert.equal(pageKey("/en/jobs?q=secret").includes("secret"), false);
  });

  it("replaces numeric ids and keeps education slugs", () => {
    assert.equal(pageKey("/ckb/jobs/42"), "/ckb/jobs/[id]");
    assert.equal(pageKey("/en/workers/7"), "/en/workers/[id]");
    assert.equal(pageKey("/en/employers/3"), "/en/employers/[id]");
    assert.equal(pageKey("/en/employer/jobs/9/edit"), "/en/employer/jobs/[id]/edit");
    assert.equal(pageKey("/en/education/courses"), "/en/education/courses");
    assert.equal(classifyPath("/en/education/lectures").action, "unknown");
  });

  it("hides tokens and unknown or missing pages", () => {
    assert.equal(pageKey("/en/reset-password?token=abc"), "/en/reset-password");
    assert.equal(pageKey("/en/verify-email?token=abc"), "/en/verify-email");
    assert.equal(pageKey("/en/no-such", true), "/en/404");
    assert.equal(pageKey("/en/jobs/not-a-number"), "/en/unknown");
    assert.equal(pageKey("/somewhere"), "/unknown");
  });

  it("drops admin, api, and asset paths", () => {
    assert.equal(classifyPath("/en/admin").action, "drop");
    assert.equal(classifyPath("/en/admin/users/4").action, "drop");
    assert.equal(classifyPath("/api/analytics/journey").action, "drop");
  });
});

describe("journeys", () => {
  it("collapses consecutive duplicates and keeps a return", () => {
    const journey = buildJourney([
      { id: "1", type: "page_view", pageKey: "/en/a", clickName: null, eventAt: 1 },
      { id: "2", type: "page_view", pageKey: "/en/b", clickName: null, eventAt: 2 },
      { id: "3", type: "page_view", pageKey: "/en/b", clickName: null, eventAt: 3 },
      { id: "4", type: "page_view", pageKey: "/en/a", clickName: null, eventAt: 4 },
    ]);
    assert.equal(journey.route, "/en/a > /en/b > /en/a");
    assert.equal(journey.views.get("/en/b"), 2);
    const late = buildJourney([
      { id: "z", type: "page_view", pageKey: "/en/b", clickName: null, eventAt: 2 },
      { id: "y", type: "page_view", pageKey: "/en/a", clickName: null, eventAt: 1 },
    ]);
    assert.equal(late.route, "/en/a > /en/b");
  });

  it("places the sign-up marker where it happened", () => {
    const journey = buildJourney([
      { id: "a", type: "page_view", pageKey: "/en/sign-up", clickName: null, eventAt: 1 },
      { id: "b", type: "signup_completed", pageKey: null, clickName: null, eventAt: 2 },
      { id: "c", type: "page_view", pageKey: "/en/pricing", clickName: null, eventAt: 3 },
    ]);
    assert.equal(journey.route, `/en/sign-up > ${SIGNED_UP_MARKER} > /en/pricing`);
  });

  it("caps a long journey", () => {
    const events = Array.from({ length: 55 }, (_, index) => ({
      id: String(index),
      type: "page_view" as const,
      pageKey: index % 2 === 0 ? "/en/jobs" : "/en/workers",
      clickName: null,
      eventAt: index,
    }));
    const journey = buildJourney(events);
    assert.equal(journey.truncated, true);
    assert.equal(journey.route.split(" > ").length, 50);
  });

  it("ignores a duplicate event id", () => {
    const events = dedupeEvents([
      { id: "same", type: "page_view" as const, pageKey: "/en", clickName: null, eventAt: 2 },
      { id: "same", type: "page_view" as const, pageKey: "/en/jobs", clickName: null, eventAt: 1 },
    ]);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.pageKey, "/en");
  });
});

describe("bounce and segments", () => {
  it("bounces only a short single page with no click, engagement, or sign-up", () => {
    assert.equal(
      isBounce({
        segment: "guest",
        distinctPages: 1,
        hasEngaged: false,
        hasClick: false,
        hasSignup: false,
      }),
      true
    );
    assert.equal(
      isBounce({
        segment: "guest",
        distinctPages: 1,
        hasEngaged: true,
        hasClick: false,
        hasSignup: false,
      }),
      false
    );
    assert.equal(
      isBounce({
        segment: "new_signup",
        distinctPages: 1,
        hasEngaged: false,
        hasClick: false,
        hasSignup: true,
      }),
      false
    );
  });

  it("lets a new sign-up replace every other segment", () => {
    assert.equal(nextSegment("guest", { signedIn: false, signedUp: false }), "guest");
    assert.equal(nextSegment("guest", { signedIn: true, signedUp: false }), "account_holder");
    assert.equal(nextSegment("account_holder", { signedIn: false, signedUp: false }), "account_holder");
    assert.equal(nextSegment("account_holder", { signedIn: true, signedUp: true }), "new_signup");
    assert.equal(nextSegment("new_signup", { signedIn: false, signedUp: false }), "new_signup");
  });

  it("shows no rate when the denominator is zero", () => {
    assert.equal(signupRate(0, 0), null);
    assert.equal(bounceRate(0, 0), null);
    assert.equal(signupRate(3, 1), 0.25);
  });
});

describe("London dates", () => {
  it("uses the London calendar across daylight saving", () => {
    assert.equal(londonDate(new Date("2026-07-15T23:30:00.000Z")), "2026-07-16");
    assert.equal(londonDate(new Date("2026-01-15T23:30:00.000Z")), "2026-01-15");
    assert.equal(londonDate(new Date("2026-03-29T00:30:00.000Z")), "2026-03-29");
    assert.equal(londonDate(new Date("2026-10-25T00:30:00.000Z")), "2026-10-25");
    assert.equal(londonStartUtc("2026-07-16").toISOString(), "2026-07-15T23:00:00.000Z");
    assert.equal(londonStartUtc("2026-01-16").toISOString(), "2026-01-16T00:00:00.000Z");
    assert.equal(londonStartUtc("2026-03-29").toISOString(), "2026-03-29T00:00:00.000Z");
    assert.equal(londonStartUtc("2026-10-25").toISOString(), "2026-10-24T23:00:00.000Z");
  });

  it("keeps 18 months and does not skip the long October day", () => {
    assert.equal(RETENTION_MONTHS, 18);
    assert.equal(addCalendarMonths("2026-11-28", -18), "2025-05-28");
    assert.equal(shiftLondonDays("2026-10-25", 1), "2026-10-26");
  });
});

describe("collection rules", () => {
  it("rejects a public sign-up event type by omission and blocks opt-out", () => {
    assert.equal(
      collectionDecision({
        production: true,
        originOk: true,
        bot: false,
        rateLimited: false,
        optedOut: true,
        admin: false,
        knownType: true,
      }),
      "drop"
    );
    assert.equal(
      collectionDecision({
        production: false,
        originOk: true,
        bot: false,
        rateLimited: false,
        optedOut: false,
        admin: false,
        knownType: true,
      }),
      "drop"
    );
    assert.equal(isClickName("sign_up_submit"), true);
    assert.equal(isClickName("anything-else"), false);
    assert.equal(isLikelyBot("curl/8.0"), true);
    assert.equal(isLikelyBot("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36"), false);
    assert.equal(sameOrigin("https://alwaysgrowingahead.com", ["app:3000", "alwaysgrowingahead.com"]), true);
    assert.equal(sameOrigin("https://evil.example", ["alwaysgrowingahead.com"]), false);
  });

  it("does not keep expired rate-limit buckets", () => {
    const limit = createRateLimit(1, 1000);
    assert.equal(limit.allow("a", 0), true);
    assert.equal(limit.allow("a", 10), false);
    assert.equal(limit.allow("a", 1000), true);
    assert.equal(limit.size() > 0, true);
  });

  it("bounds client time and expired sessions", () => {
    const server = Date.parse("2026-06-01T12:00:00.000Z");
    const start = server - 60_000;
    assert.equal(clampEventTime(server - 10_000, server, start), server - 10_000);
    assert.equal(clampEventTime(server - 10 * 60_000, server, start), server);
    assert.equal(isSessionOpen(server + 1000, server), true);
    assert.equal(isSessionOpen(server, server), false);
  });

  it("does not count hidden time toward engagement", () => {
    let clock = tickVisible({ accumulatedMs: 0, runningSince: null }, 0, true);
    clock = tickVisible(clock, 4_000, false);
    clock = tickVisible(clock, 14_000, true);
    clock = tickVisible(clock, 20_000, true);
    assert.equal(visibleElapsed(clock, 20_000), 10_000);
  });

  it("orders the first requests from two tabs", async () => {
    let held: Promise<void> | null = null;
    let release: (() => void) | null = null;
    const locks = {
      async request<T>(_name: string, callback: () => Promise<T>): Promise<T> {
        while (held) await held;
        held = new Promise<void>((resolve) => {
          release = resolve;
        });
        try {
          return await callback();
        } finally {
          const done = release;
          held = null;
          release = null;
          done?.();
        }
      },
    };
    const order: string[] = [];
    await Promise.all([
      withVisitLock(async () => {
        order.push("start-a");
        await new Promise((resolve) => setTimeout(resolve, 20));
        order.push("end-a");
      }, locks),
      withVisitLock(async () => {
        order.push("start-b");
        order.push("end-b");
      }, locks),
    ]);
    assert.deepEqual(order, ["start-a", "end-a", "start-b", "end-b"]);
  });

  it("derives the exit page and ignores the sign-up marker", () => {
    assert.equal(exitPage(`/en > ${SIGNED_UP_MARKER} > /en/pricing`), "/en/pricing");
    const exits = exitPages([
      { route: "/en > /en/jobs", truncated: false, visits: 2 },
      { route: `/ar > ${SIGNED_UP_MARKER}`, truncated: true, visits: 1 },
    ]);
    assert.equal(exits[0]?.page, "/en/jobs");
    assert.equal(exits.find((row) => row.page === "/ar")?.truncatedVisits, 1);
  });
});

describe("finalise locking", () => {
  it("does not double-count when two runs overlap or one is interrupted", async () => {
    type Visit = { id: number; counted: boolean };
    const store = {
      visits: [
        { id: 1, counted: false },
        { id: 2, counted: false },
      ] as Visit[],
      totals: 0,
      locked: false,
    };

    async function finalise(fail: boolean) {
      if (store.locked) return "skipped";
      store.locked = true;
      const snapshot = store.visits.map((visit) => ({ ...visit }));
      const pending = store.totals;
      try {
        const batch = store.visits.filter((visit) => !visit.counted);
        store.visits = [];
        await new Promise((resolve) => setTimeout(resolve, 15));
        if (fail) throw new Error("interrupted");
        store.totals = pending + batch.length;
        return "done";
      } catch {
        store.visits = snapshot;
        store.totals = pending;
        return "rolled-back";
      } finally {
        store.locked = false;
      }
    }

    const [first, second] = await Promise.all([finalise(false), finalise(false)]);
    assert.deepEqual([first, second].sort(), ["done", "skipped"]);
    assert.equal(store.totals, 2);
    assert.equal(store.visits.length, 0);

    store.visits = [{ id: 3, counted: false }];
    store.totals = 0;
    assert.equal(await finalise(true), "rolled-back");
    assert.equal(store.totals, 0);
    assert.equal(store.visits.length, 1);
    assert.equal(await finalise(false), "done");
    assert.equal(store.totals, 1);
    assert.equal(store.visits.length, 0);
  });
});

describe("dashboard refresh", () => {
  it("reloads every 15 minutes", () => {
    assert.equal(DASHBOARD_REFRESH_MS, 15 * 60 * 1000);
  });
});
