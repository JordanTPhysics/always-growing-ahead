import { createHash, randomBytes } from "node:crypto";
import { createRateLimit } from "@/lib/analytics/journey/gates";

const salt = randomBytes(16).toString("hex");
const limiter = createRateLimit(60, 60_000);

/** True when this request should be refused. The address is not stored. */
export function isRateLimited(request: Request, now = Date.now()): boolean {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const key = createHash("sha256").update(`${salt}:${ip}`).digest("hex");
  return !limiter.allow(key, now);
}
