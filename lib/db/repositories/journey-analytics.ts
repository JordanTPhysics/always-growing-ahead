import { createHash } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { pool } from "@/lib/db/pool";
import {
  FINALISE_LOCK,
  IDLE_BEFORE_FINALISE_MS,
  RETENTION_MONTHS,
  type JourneySegment,
  type StoredLocale,
} from "@/lib/analytics/journey/constants";
import { addCalendarMonths, londonDate } from "@/lib/analytics/journey/london";
import {
  buildJourney,
  isBounce,
  type JourneyEventInput,
  type JourneyEventKind,
} from "@/lib/analytics/journey/metrics";

type SessionRow = RowDataPacket & {
  id: number;
  segment: JourneySegment;
  locale: StoredLocale;
  started_at: Date;
  expires_at: Date;
  signup_recorded: number;
};

type EventRow = RowDataPacket & {
  id: string;
  session_id: number;
  event_type: JourneyEventKind;
  page_key: string | null;
  click_name: string | null;
  event_at: Date;
};

export type LiveSession = {
  id: number;
  segment: JourneySegment;
  locale: StoredLocale;
  startedAt: Date;
  expiresAt: Date;
  signupRecorded: boolean;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

async function connection<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    return await fn(conn);
  } finally {
    conn.release();
  }
}

export async function findLiveSession(sessionHash: string): Promise<LiveSession | null> {
  const [rows] = await pool.execute<SessionRow[]>(
    `SELECT id, segment, locale, started_at, expires_at, signup_recorded
     FROM journey_sessions
     WHERE session_hash = ?
     LIMIT 1`,
    [sessionHash]
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    segment: row.segment,
    locale: row.locale,
    startedAt: asDate(row.started_at),
    expiresAt: asDate(row.expires_at),
    signupRecorded: Boolean(row.signup_recorded),
  };
}

export async function createLiveSession(input: {
  sessionHash: string;
  segment: JourneySegment;
  locale: StoredLocale;
  now: Date;
  expiresAt: Date;
}): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `INSERT INTO journey_sessions
       (session_hash, segment, locale, started_at, last_activity_at, expires_at, signup_recorded)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [input.sessionHash, input.segment, input.locale, input.now, input.now, input.expiresAt]
  );
  return Number(result.insertId);
}

export async function touchLiveSession(input: {
  id: number;
  segment: JourneySegment;
  now: Date;
  expiresAt: Date;
}): Promise<boolean> {
  const [result] = await pool.execute<ResultSetHeader>(
    `UPDATE journey_sessions
     SET segment = ?, last_activity_at = ?, expires_at = ?
     WHERE id = ? AND expires_at > ?`,
    [input.segment, input.now, input.expiresAt, input.id, input.now]
  );
  return result.affectedRows > 0;
}

export async function insertLiveEvent(input: {
  id: string;
  sessionId: number;
  type: JourneyEventKind;
  pageKey: string | null;
  clickName: string | null;
  eventAt: Date;
  receivedAt: Date;
}): Promise<void> {
  await pool.execute(
    `INSERT IGNORE INTO journey_events
       (id, session_id, event_type, page_key, click_name, event_at, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.sessionId,
      input.type,
      input.pageKey,
      input.clickName,
      input.eventAt,
      input.receivedAt,
    ]
  );
}

export async function sessionAllowsEngaged(sessionId: number): Promise<boolean> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT
       SUM(event_type = 'engaged') AS engaged,
       COUNT(DISTINCT CASE WHEN event_type = 'page_view' THEN page_key END) AS pages
     FROM journey_events
     WHERE session_id = ?`,
    [sessionId]
  );
  const engaged = Number(rows[0]?.engaged ?? 0);
  const pages = Number(rows[0]?.pages ?? 0);
  return engaged === 0 && pages <= 1;
}

export async function deleteLiveSession(sessionHash: string): Promise<void> {
  await pool.execute("DELETE FROM journey_sessions WHERE session_hash = ?", [sessionHash]);
}

export async function recordSignupOnSession(input: {
  sessionHash: string;
  eventId: string;
  now: Date;
  expiresAt: Date;
}): Promise<boolean> {
  return connection(async (conn) => {
    await conn.beginTransaction();
    try {
      const [updated] = await conn.execute<ResultSetHeader>(
        `UPDATE journey_sessions
         SET segment = 'new_signup',
             signup_recorded = 1,
             last_activity_at = ?,
             expires_at = ?
         WHERE session_hash = ?
           AND expires_at > ?
           AND signup_recorded = 0`,
        [input.now, input.expiresAt, input.sessionHash, input.now]
      );
      if (updated.affectedRows !== 1) {
        await conn.commit();
        return false;
      }
      const [rows] = await conn.execute<RowDataPacket[]>(
        "SELECT id FROM journey_sessions WHERE session_hash = ? LIMIT 1",
        [input.sessionHash]
      );
      const sessionId = Number(rows[0]?.id ?? 0);
      if (!sessionId) {
        await conn.rollback();
        return false;
      }
      await conn.execute(
        `INSERT IGNORE INTO journey_events
           (id, session_id, event_type, page_key, click_name, event_at, received_at)
         VALUES (?, ?, 'signup_completed', NULL, NULL, ?, ?)`,
        [input.eventId, sessionId, input.now, input.now]
      );
      await conn.commit();
      return true;
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  });
}

function routeHash(route: string, truncated: boolean): string {
  return createHash("sha256").update(`${truncated ? "1" : "0"}|${route}`).digest("hex");
}

async function addTotals(
  conn: PoolConnection,
  day: string,
  locale: StoredLocale,
  segment: JourneySegment,
  visits: number,
  bounces: number,
  signups: number
) {
  await conn.execute(
    `INSERT INTO journey_daily_totals (day, locale, segment, visits, bounces, signups)
     VALUES (?, ?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE
       visits = journey_daily_totals.visits + new.visits,
       bounces = journey_daily_totals.bounces + new.bounces,
       signups = journey_daily_totals.signups + new.signups`,
    [day, locale, segment, visits, bounces, signups]
  );
}

async function retainAggregates(conn: PoolConnection, now: Date) {
  const cutoff = addCalendarMonths(londonDate(now), -RETENTION_MONTHS);
  const tables = [
    "journey_daily_totals",
    "journey_daily_journeys",
    "journey_daily_pages",
    "journey_daily_landings",
    "journey_daily_clicks",
  ];
  for (const table of tables) {
    await conn.execute(`DELETE FROM ${table} WHERE day < ?`, [cutoff]);
  }
}

/**
 * Add idle visits to the daily tables and delete their live rows.
 * One MySQL advisory lock, then one transaction, so overlapping runs
 * cannot count the same visit twice. A failure rolls the transaction back.
 * Callers must invoke this. There is no scheduled job.
 */
export async function finaliseIdleSessions(
  limit: number,
  now = new Date()
): Promise<{ acquired: boolean; processed: number }> {
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [lockRows] = await conn.query<RowDataPacket[]>(
      "SELECT GET_LOCK(?, 0) AS locked",
      [FINALISE_LOCK]
    );
    if (Number(lockRows[0]?.locked) !== 1) {
      return { acquired: false, processed: 0 };
    }
    locked = true;
    const cutoff = new Date(now.getTime() - IDLE_BEFORE_FINALISE_MS);
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    await conn.beginTransaction();
    const [sessions] = await conn.query<SessionRow[]>(
      `SELECT id, segment, locale, started_at, expires_at, signup_recorded
       FROM journey_sessions
       WHERE last_activity_at < ?
       ORDER BY id
       LIMIT ${safeLimit}
       FOR UPDATE`,
      [cutoff]
    );

    if (sessions.length > 0) {
      const ids = sessions.map((session) => Number(session.id));
      const placeholders = ids.map(() => "?").join(", ");
      const [events] = await conn.query<EventRow[]>(
        `SELECT id, session_id, event_type, page_key, click_name, event_at
         FROM journey_events
         WHERE session_id IN (${placeholders})`,
        ids
      );
      const bySession = new Map<number, JourneyEventInput[]>();
      for (const event of events) {
        const sessionId = Number(event.session_id);
        const list = bySession.get(sessionId) ?? [];
        list.push({
          id: event.id,
          type: event.event_type,
          pageKey: event.page_key,
          clickName: event.click_name,
          eventAt: asDate(event.event_at).getTime(),
        });
        bySession.set(sessionId, list);
      }

      for (const session of sessions) {
        const sessionId = Number(session.id);
        const journey = buildJourney(bySession.get(sessionId) ?? []);
        if (journey.views.size === 0) continue;
        const segment: JourneySegment = journey.hasSignup ? "new_signup" : session.segment;
        const day = londonDate(asDate(session.started_at));
        const locale = session.locale;
        const bounce = isBounce({
          segment,
          distinctPages: journey.distinctPages,
          hasEngaged: journey.hasEngaged,
          hasClick: journey.hasClick,
          hasSignup: journey.hasSignup,
        });
        await addTotals(conn, day, locale, segment, 1, bounce ? 1 : 0, segment === "new_signup" ? 1 : 0);
        if (journey.route) {
          await conn.execute(
            `INSERT INTO journey_daily_journeys
               (day, locale, segment, route_hash, route, truncated, visits)
             VALUES (?, ?, ?, ?, ?, ?, 1) AS new
             ON DUPLICATE KEY UPDATE
               visits = journey_daily_journeys.visits + new.visits`,
            [
              day,
              locale,
              segment,
              routeHash(journey.route, journey.truncated),
              journey.route,
              journey.truncated ? 1 : 0,
            ]
          );
        }
        if (journey.landingPage) {
          await conn.execute(
            `INSERT INTO journey_daily_landings
               (day, locale, segment, page_key, visits, bounces)
             VALUES (?, ?, ?, ?, 1, ?) AS new
             ON DUPLICATE KEY UPDATE
               visits = journey_daily_landings.visits + new.visits,
               bounces = journey_daily_landings.bounces + new.bounces`,
            [day, locale, segment, journey.landingPage, bounce ? 1 : 0]
          );
        }
        for (const [page, views] of journey.views) {
          await conn.execute(
            `INSERT INTO journey_daily_pages
               (day, locale, segment, page_key, views, visits)
             VALUES (?, ?, ?, ?, ?, 1) AS new
             ON DUPLICATE KEY UPDATE
               views = journey_daily_pages.views + new.views,
               visits = journey_daily_pages.visits + new.visits`,
            [day, locale, segment, page, views]
          );
        }
        for (const click of journey.clicks.values()) {
          await conn.execute(
            `INSERT INTO journey_daily_clicks
               (day, locale, segment, page_key, element, clicks, visits)
             VALUES (?, ?, ?, ?, ?, ?, 1) AS new
             ON DUPLICATE KEY UPDATE
               clicks = journey_daily_clicks.clicks + new.clicks,
               visits = journey_daily_clicks.visits + new.visits`,
            [day, locale, segment, click.page, click.element, click.clicks]
          );
        }
      }

      await conn.query(
        `DELETE FROM journey_sessions WHERE id IN (${placeholders})`,
        ids
      );
    }

    await retainAggregates(conn, now);
    await conn.execute(
      `INSERT INTO journey_maintenance (id, last_finalised_at)
       VALUES (1, ?) AS new
       ON DUPLICATE KEY UPDATE last_finalised_at = new.last_finalised_at`,
      [now]
    );
    await conn.commit();
    return { acquired: true, processed: sessions.length };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // The connection may already be clean.
    }
    throw err;
  } finally {
    if (locked) {
      try {
        await conn.query("SELECT RELEASE_LOCK(?)", [FINALISE_LOCK]);
      } catch {
        // Releasing a lock must not hide the original error.
      }
    }
    conn.release();
  }
}

export async function countIdleSessions(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IDLE_BEFORE_FINALISE_MS);
  const [rows] = await pool.execute<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM journey_sessions WHERE last_activity_at < ?",
    [cutoff]
  );
  return Number(rows[0]?.n ?? 0);
}

export async function countActiveSessions(input: {
  now: Date;
  locale: StoredLocale | "all";
  segment: JourneySegment | "all";
}): Promise<number> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS n
     FROM journey_sessions
     WHERE expires_at > ?
       AND (? = 'all' OR locale = ?)
       AND (? = 'all' OR segment = ?)`,
    [input.now, input.locale, input.locale, input.segment, input.segment]
  );
  return Number(rows[0]?.n ?? 0);
}

export async function oldestLiveStart(): Promise<Date | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    "SELECT MIN(started_at) AS oldest FROM journey_sessions"
  );
  const value = rows[0]?.oldest;
  if (!value) return null;
  return asDate(value as Date | string);
}

export async function lastFinalisedAt(): Promise<Date | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    "SELECT last_finalised_at FROM journey_maintenance WHERE id = 1"
  );
  const value = rows[0]?.last_finalised_at;
  if (!value) return null;
  return asDate(value as Date | string);
}

export type DailyTotalRow = {
  day: string;
  segment: JourneySegment;
  visits: number;
  bounces: number;
  signups: number;
};

function dayString(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export async function loadDailyTotals(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
  segment: JourneySegment | "all";
}): Promise<DailyTotalRow[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT day, segment,
            SUM(visits) AS visits,
            SUM(bounces) AS bounces,
            SUM(signups) AS signups
     FROM journey_daily_totals
     WHERE day >= ? AND day <= ?
       AND (? = 'all' OR locale = ?)
       AND (? = 'all' OR segment = ?)
     GROUP BY day, segment
     ORDER BY day`,
    [input.from, input.to, input.locale, input.locale, input.segment, input.segment]
  );
  return rows.map((row) => ({
    day: dayString(row.day as Date | string),
    segment: row.segment as JourneySegment,
    visits: Number(row.visits ?? 0),
    bounces: Number(row.bounces ?? 0),
    signups: Number(row.signups ?? 0),
  }));
}

export async function loadSegmentTotals(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
}): Promise<DailyTotalRow[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT segment,
            SUM(visits) AS visits,
            SUM(bounces) AS bounces,
            SUM(signups) AS signups
     FROM journey_daily_totals
     WHERE day >= ? AND day <= ?
       AND (? = 'all' OR locale = ?)
     GROUP BY segment`,
    [input.from, input.to, input.locale, input.locale]
  );
  return rows.map((row) => ({
    day: input.from,
    segment: row.segment as JourneySegment,
    visits: Number(row.visits ?? 0),
    bounces: Number(row.bounces ?? 0),
    signups: Number(row.signups ?? 0),
  }));
}

export async function loadJourneys(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
  segment: JourneySegment | "all";
  search: string;
  sort: "visits" | "route";
  direction: "asc" | "desc";
  limit: number;
  offset: number;
}): Promise<{ rows: { route: string; truncated: boolean; visits: number }[]; total: number }> {
  const filters = [
    "day >= ?",
    "day <= ?",
    "(? = 'all' OR locale = ?)",
    "(? = 'all' OR segment = ?)",
  ];
  const params: Array<string | number> = [
    input.from,
    input.to,
    input.locale,
    input.locale,
    input.segment,
    input.segment,
  ];
  if (input.search) {
    filters.push("route LIKE ? ESCAPE '\\\\'");
    params.push(`%${input.search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
  }
  const where = filters.join(" AND ");
  const [countRows] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM (
       SELECT route, truncated
       FROM journey_daily_journeys
       WHERE ${where}
       GROUP BY route, truncated
     ) grouped`,
    params
  );
  const orderColumn = input.sort === "route" ? "route" : "visits";
  const direction = input.direction === "asc" ? "ASC" : "DESC";
  const safeLimit = Math.max(1, Math.min(100, Math.floor(input.limit)));
  const safeOffset = Math.max(0, Math.floor(input.offset));
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT route, truncated, SUM(visits) AS visits
     FROM journey_daily_journeys
     WHERE ${where}
     GROUP BY route, truncated
     ORDER BY ${orderColumn} ${direction}, route ASC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params
  );
  return {
    total: Number(countRows[0]?.n ?? 0),
    rows: rows.map((row) => ({
      route: String(row.route),
      truncated: Boolean(row.truncated),
      visits: Number(row.visits ?? 0),
    })),
  };
}

export async function loadJourneyRoutes(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
  segment: JourneySegment | "all";
}): Promise<{ route: string; truncated: boolean; visits: number }[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT route, truncated, SUM(visits) AS visits
     FROM journey_daily_journeys
     WHERE day >= ? AND day <= ?
       AND (? = 'all' OR locale = ?)
       AND (? = 'all' OR segment = ?)
     GROUP BY route, truncated`,
    [input.from, input.to, input.locale, input.locale, input.segment, input.segment]
  );
  return rows.map((row) => ({
    route: String(row.route),
    truncated: Boolean(row.truncated),
    visits: Number(row.visits ?? 0),
  }));
}

export async function loadLandings(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
  segment: JourneySegment | "all";
}): Promise<{ page: string; visits: number; bounces: number }[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT page_key, SUM(visits) AS visits, SUM(bounces) AS bounces
     FROM journey_daily_landings
     WHERE day >= ? AND day <= ?
       AND (? = 'all' OR locale = ?)
       AND (? = 'all' OR segment = ?)
     GROUP BY page_key
     ORDER BY visits DESC, page_key ASC
     LIMIT 50`,
    [input.from, input.to, input.locale, input.locale, input.segment, input.segment]
  );
  return rows.map((row) => ({
    page: String(row.page_key),
    visits: Number(row.visits ?? 0),
    bounces: Number(row.bounces ?? 0),
  }));
}

export async function loadPages(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
}): Promise<{ segment: JourneySegment; page: string; views: number; visits: number }[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT segment, page_key, SUM(views) AS views, SUM(visits) AS visits
     FROM journey_daily_pages
     WHERE day >= ? AND day <= ?
       AND (? = 'all' OR locale = ?)
     GROUP BY segment, page_key
     ORDER BY visits DESC`,
    [input.from, input.to, input.locale, input.locale]
  );
  return rows.map((row) => ({
    segment: row.segment as JourneySegment,
    page: String(row.page_key),
    views: Number(row.views ?? 0),
    visits: Number(row.visits ?? 0),
  }));
}

export async function loadClicks(input: {
  from: string;
  to: string;
  locale: StoredLocale | "all";
}): Promise<
  { segment: JourneySegment; page: string; element: string; clicks: number; visits: number }[]
> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT segment, page_key, element, SUM(clicks) AS clicks, SUM(visits) AS visits
     FROM journey_daily_clicks
     WHERE day >= ? AND day <= ?
       AND (? = 'all' OR locale = ?)
     GROUP BY segment, page_key, element
     ORDER BY clicks DESC`,
    [input.from, input.to, input.locale, input.locale]
  );
  return rows.map((row) => ({
    segment: row.segment as JourneySegment,
    page: String(row.page_key),
    element: String(row.element),
    clicks: Number(row.clicks ?? 0),
    visits: Number(row.visits ?? 0),
  }));
}
