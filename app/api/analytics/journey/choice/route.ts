import { NextResponse } from "next/server";
import { z } from "zod";
import { CHOICE_COOKIE, VISIT_COOKIE } from "@/lib/analytics/journey/constants";
import { choiceCookie, clearCookie } from "@/lib/analytics/journey/cookies";
import { sameOrigin } from "@/lib/analytics/journey/gates";
import { hashSessionToken, isSessionToken } from "@/lib/analytics/journey/session-token";
import { deleteLiveSession } from "@/lib/db/repositories/journey-analytics";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    action: z.enum(["dismiss", "off", "on"]),
  })
  .strict();

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName !== name) continue;
    try {
      return decodeURIComponent(rest.join("="));
    } catch {
      return rest.join("=");
    }
  }
  return null;
}

export async function POST(request: Request) {
  const originOk = sameOrigin(request.headers.get("origin"), [
    request.headers.get("host"),
    request.headers.get("x-forwarded-host"),
  ]);
  if (!originOk) {
    return NextResponse.json(
      { error: "Invalid choice" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const text = await request.text().catch(() => "");
  if (text.length > 200) {
    return NextResponse.json(
      { error: "Invalid choice" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid choice" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store" } }
  );
  if (parsed.data.action === "off") {
    const visit = readCookie(request.headers.get("cookie"), VISIT_COOKIE);
    if (isSessionToken(visit)) {
      try {
        await deleteLiveSession(hashSessionToken(visit));
      } catch {
        console.error("journey analytics failed");
      }
    }
    response.cookies.set(CHOICE_COOKIE, "off", choiceCookie("off"));
    response.cookies.set(VISIT_COOKIE, "", clearCookie());
    return response;
  }

  response.cookies.set(CHOICE_COOKIE, "shown", choiceCookie("shown"));
  return response;
}
