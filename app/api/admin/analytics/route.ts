import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api/admin";
import {
  LIVE_ROW_WARNING_MS,
  SEGMENTS,
  type JourneySegment,
  type StoredLocale,
} from "@/lib/analytics/journey/constants";
import { londonDate, londonStartUtc, shiftLondonDays } from "@/lib/analytics/journey/london";
import {
  bounceRate,
  dailySeries,
  exitPages,
  signupRate,
  sumSegments,
  topBySegment,
} from "@/lib/analytics/journey/report";
import { drainForDashboard } from "@/lib/analytics/journey/schedule";
import { countUsersCreatedBetween } from "@/lib/db/repositories/users";
import {
  countActiveSessions,
  lastFinalisedAt,
  loadClicks,
  loadDailyTotals,
  loadJourneyRoutes,
  loadJourneys,
  loadLandings,
  loadPages,
  loadSegmentTotals,
  oldestLiveStart,
} from "@/lib/db/repositories/journey-analytics";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isLocale(value: string | null): value is StoredLocale | "all" {
  return value === "all" || value === "en" || value === "ar" || value === "ckb" || value === "und";
}

function isSegment(value: string | null): value is JourneySegment | "all" {
  return value === "all" || value === "guest" || value === "new_signup" || value === "account_holder";
}

export async function GET(request: Request) {
  const { error } = await requireAdmin();
  if (error) {
    error.headers.set("Cache-Control", "private, no-store");
    return error;
  }

  const url = new URL(request.url);
  const today = londonDate(new Date());
  const from = url.searchParams.get("from") ?? shiftLondonDays(today, -29);
  const to = url.searchParams.get("to") ?? today;
  const locale = url.searchParams.get("locale") ?? "all";
  const segment = url.searchParams.get("segment") ?? "all";
  const search = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const sort = url.searchParams.get("sort") === "route" ? "route" : "visits";
  const direction = url.searchParams.get("dir") === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);

  if (!DATE.test(from) || !DATE.test(to) || from > to || !isLocale(locale) || !isSegment(segment)) {
    return NextResponse.json(
      { error: "Invalid analytics query" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  let backlog = false;
  try {
  backlog = await drainForDashboard();
  const now = new Date();
  const range = { from, to, locale, segment };
  const [dailyRows, segmentRows, journeys, routes, landings, pages, clicks, activeSessions, finalised, oldest] =
    await Promise.all([
      loadDailyTotals(range),
      loadSegmentTotals({ from, to, locale }),
      loadJourneys({
        ...range,
        search,
        sort,
        direction,
        limit: 20,
        offset: (page - 1) * 20,
      }),
      loadJourneyRoutes(range),
      loadLandings(range),
      loadPages({ from, to, locale }),
      loadClicks({ from, to, locale }),
      countActiveSessions({ now, locale, segment }),
      lastFinalisedAt(),
      oldestLiveStart(),
    ]);

  const filteredSegments =
    segment === "all" ? segmentRows : segmentRows.filter((row) => row.segment === segment);
  const totals = sumSegments(filteredSegments);
  const allSegments = sumSegments(segmentRows);
  const accountStart = londonStartUtc(from);
  const accountEnd = londonStartUtc(shiftLondonDays(to, 1));
  let accountsCreated = 0;
  try {
    accountsCreated = await countUsersCreatedBetween(accountStart, accountEnd);
  } catch {
    console.error("journey analytics failed");
  }

  const liveAge = oldest ? now.getTime() - oldest.getTime() : 0;
  const body = {
    from,
    to,
    locale,
    segment,
    generatedAt: now.toISOString(),
    lastFinalisedAt: finalised ? finalised.toISOString() : null,
    backlog,
    liveWarning: oldest != null && liveAge > LIVE_ROW_WARNING_MS,
    activeSessions,
    visits: totals.visits,
    bounces: totals.bounces,
    signups: totals.signups,
    accountsCreated,
    guestVisits: allSegments.bySegment.guest.visits,
    newSignupVisits: allSegments.bySegment.new_signup.visits,
    signupRate: signupRate(
      allSegments.bySegment.guest.visits,
      allSegments.bySegment.new_signup.visits
    ),
    bounceRate: bounceRate(totals.bounces, totals.visits),
    segmentVisits: {
      guest: allSegments.bySegment.guest.visits,
      new_signup: allSegments.bySegment.new_signup.visits,
      account_holder: allSegments.bySegment.account_holder.visits,
    },
    daily: dailySeries(from, to, dailyRows),
    journeys: {
      total: journeys.total,
      page,
      pageSize: 20,
      rows: journeys.rows.map((row) => ({
        ...row,
        share: totals.visits > 0 ? row.visits / totals.visits : null,
      })),
    },
    landings: landings.map((row) => ({
      ...row,
      bounceRate: bounceRate(row.bounces, row.visits),
    })),
    exits: exitPages(routes),
    pages: topBySegment(pages),
    clicks: topBySegment(clicks),
    segments: SEGMENTS,
  };

  return NextResponse.json(body, {
    headers: { "Cache-Control": "private, no-store" },
  });
  } catch {
    console.error("journey analytics failed");
    return NextResponse.json(
      { unavailable: true },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
