import { SEGMENTS, SIGNED_UP_MARKER, type JourneySegment } from "@/lib/analytics/journey/constants";
import { exitPage, rate } from "@/lib/analytics/journey/metrics";
import { shiftLondonDays } from "@/lib/analytics/journey/london";

export type SegmentTotals = {
  segment: JourneySegment;
  visits: number;
  bounces: number;
  signups: number;
};

export function eachLondonDay(from: string, to: string): string[] {
  const days: string[] = [];
  let cursor = from;
  for (let guard = 0; guard < 800 && cursor <= to; guard += 1) {
    days.push(cursor);
    const next = shiftLondonDays(cursor, 1);
    if (next <= cursor) break;
    cursor = next;
  }
  return days;
}

export function signupRate(guestVisits: number, newSignupVisits: number): number | null {
  return rate(newSignupVisits, guestVisits + newSignupVisits);
}

export function bounceRate(bounces: number, visits: number): number | null {
  return rate(bounces, visits);
}

export function sumSegments(rows: SegmentTotals[]) {
  const bySegment = Object.fromEntries(
    SEGMENTS.map((segment) => [
      segment,
      { visits: 0, bounces: 0, signups: 0 },
    ])
  ) as Record<JourneySegment, { visits: number; bounces: number; signups: number }>;
  for (const row of rows) {
    const bucket = bySegment[row.segment];
    if (!bucket) continue;
    bucket.visits += row.visits;
    bucket.bounces += row.bounces;
    bucket.signups += row.signups;
  }
  const visits = SEGMENTS.reduce((sum, segment) => sum + bySegment[segment].visits, 0);
  const bounces = SEGMENTS.reduce((sum, segment) => sum + bySegment[segment].bounces, 0);
  const signups = SEGMENTS.reduce((sum, segment) => sum + bySegment[segment].signups, 0);
  return { bySegment, visits, bounces, signups };
}

export function dailySeries(
  from: string,
  to: string,
  rows: { day: string; visits: number; bounces: number; signups: number }[]
) {
  const byDay = new Map<string, { visits: number; bounces: number; signups: number }>();
  for (const row of rows) {
    const current = byDay.get(row.day) ?? { visits: 0, bounces: 0, signups: 0 };
    current.visits += row.visits;
    current.bounces += row.bounces;
    current.signups += row.signups;
    byDay.set(row.day, current);
  }
  return eachLondonDay(from, to).map((day) => {
    const current = byDay.get(day) ?? { visits: 0, bounces: 0, signups: 0 };
    return { day, ...current, bounceRate: bounceRate(current.bounces, current.visits) };
  });
}

export function exitPages(
  routes: { route: string; truncated: boolean; visits: number }[]
): { page: string; visits: number; truncatedVisits: number }[] {
  const totals = new Map<string, { visits: number; truncatedVisits: number }>();
  for (const route of routes) {
    const page = exitPage(route.route);
    if (!page || page === SIGNED_UP_MARKER) continue;
    const current = totals.get(page) ?? { visits: 0, truncatedVisits: 0 };
    current.visits += route.visits;
    if (route.truncated) current.truncatedVisits += route.visits;
    totals.set(page, current);
  }
  return [...totals.entries()]
    .map(([page, value]) => ({ page, ...value }))
    .sort((a, b) => b.visits - a.visits || a.page.localeCompare(b.page))
    .slice(0, 50);
}

export function topBySegment<T extends { segment: JourneySegment }>(
  rows: T[],
  limit = 8
): Record<JourneySegment, T[]> {
  const grouped = {
    guest: [] as T[],
    new_signup: [] as T[],
    account_holder: [] as T[],
  };
  for (const row of rows) {
    const list = grouped[row.segment];
    if (list && list.length < limit) list.push(row);
  }
  return grouped;
}
