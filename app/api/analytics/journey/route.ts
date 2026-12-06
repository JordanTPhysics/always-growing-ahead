import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { jsonError } from "@/lib/api/auth";
import { CHOICE_COOKIE, VISIT_COOKIE } from "@/lib/analytics/journey/constants";
import { clearCookie, trackingEnabled, visitCookie } from "@/lib/analytics/journey/cookies";
import { collectionDecision, isLikelyBot, sameOrigin } from "@/lib/analytics/journey/gates";
import { ingestJourneyEvent, JourneyRejected } from "@/lib/analytics/journey/ingest";
import { isRateLimited } from "@/lib/analytics/journey/request-limit";
import { scheduleFinalise } from "@/lib/analytics/journey/schedule";
import { hashSessionToken, isSessionToken } from "@/lib/analytics/journey/session-token";
import { deleteLiveSession } from "@/lib/db/repositories/journey-analytics";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    id: z.string().uuid(),
    type: z.enum(["page_view", "engaged", "click"]),
    path: z.string().max(300).optional(),
    name: z.string().max(64).optional(),
    t: z.number().finite().optional(),
    missing: z.boolean().optional(),
  })
  .strict();

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName !== name) continue;
    const value = rest.join("=");
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

function empty(status = 204) {
  return new NextResponse(null, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function forget(token: string | null) {
  if (!isSessionToken(token)) return;
  try {
    await deleteLiveSession(hashSessionToken(token));
  } catch {
    console.error("journey analytics failed");
  }
}

export async function POST(request: Request) {
  try {
    const text = await request.text();
    if (text.length > 2048) return jsonError("Invalid analytics event");
    const parsed = schema.safeParse(text ? JSON.parse(text) : null);
    if (!parsed.success) return jsonError("Invalid analytics event");

    if (!trackingEnabled()) return empty();

    const originOk = sameOrigin(request.headers.get("origin"), [
      request.headers.get("host"),
      request.headers.get("x-forwarded-host"),
    ]);
    const bot = isLikelyBot(request.headers.get("user-agent"));
    const rateLimited = isRateLimited(request);
    const visit = readCookie(request.headers.get("cookie"), VISIT_COOKIE);
    const choice = readCookie(request.headers.get("cookie"), CHOICE_COOKIE);
    const session = await auth();
    const admin = session?.user?.role === "admin";
    const decision = collectionDecision({
      production: true,
      originOk,
      bot,
      rateLimited,
      optedOut: choice === "off",
      admin,
      knownType: true,
    });

    if (decision === "drop") {
      if (choice === "off" || admin) await forget(visit);
      const response = empty();
      if (choice === "off" || admin) {
        response.cookies.set(VISIT_COOKIE, "", clearCookie());
      }
      return response;
    }
    if (decision === "reject") {
      if (!originOk) return jsonError("Invalid analytics event", 403);
      if (rateLimited) return jsonError("Invalid analytics event", 429);
      return jsonError("Invalid analytics event");
    }

    const result = await ingestJourneyEvent({
      eventId: parsed.data.id,
      type: parsed.data.type,
      path: parsed.data.path ?? "",
      missing: parsed.data.missing === true,
      clickName: parsed.data.name,
      clientTime: parsed.data.t,
      signedIn: Boolean(session?.user?.id),
      now: new Date(),
      sessionCookie: visit,
    });
    const response = empty();
    if (result.clearVisit) response.cookies.set(VISIT_COOKIE, "", clearCookie());
    if (result.setVisit) response.cookies.set(VISIT_COOKIE, result.setVisit, visitCookie());
    scheduleFinalise();
    return response;
  } catch (err) {
    if (err instanceof JourneyRejected) return jsonError("Invalid analytics event");
    if (err instanceof SyntaxError) return jsonError("Invalid analytics event");
    console.error("journey analytics failed");
    return empty();
  }
}
