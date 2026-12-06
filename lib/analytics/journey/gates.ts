const BOT =
  /bot|spider|crawler|crawl|slurp|headless|wget|curl|python-requests|go-http-client|node-fetch|axios|petalbot|ahrefs|semrush|dotbot|facebookexternalhit|whatsapp|telegrambot|slackbot|discordbot|preview/i;

export function isLikelyBot(userAgent: string | null): boolean {
  if (!userAgent) return true;
  const trimmed = userAgent.trim();
  if (trimmed.length < 12) return true;
  return BOT.test(trimmed);
}

export function sameOrigin(
  origin: string | null,
  hosts: Array<string | null | undefined>
): boolean {
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  return hosts.some((value) => {
    const host = value?.split(",")[0]?.trim();
    return Boolean(host) && host === originHost;
  });
}

export type CollectionDecision = "accept" | "drop" | "reject";

export function collectionDecision(input: {
  production: boolean;
  originOk: boolean;
  bot: boolean;
  rateLimited: boolean;
  optedOut: boolean;
  admin: boolean;
  knownType: boolean;
}): CollectionDecision {
  if (!input.production) return "drop";
  if (!input.originOk || !input.knownType) return "reject";
  if (input.rateLimited) return "reject";
  if (input.bot || input.optedOut || input.admin) return "drop";
  return "accept";
}

type Bucket = { count: number; resetAt: number };

/**
 * In-memory limit. Keys are hashes, never written to the database.
 * One app process only; a second instance would not share this map.
 */
export function createRateLimit(limit: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();
  let calls = 0;

  return {
    allow(key: string, now: number): boolean {
      calls += 1;
      if (calls % 100 === 0) {
        for (const [id, bucket] of buckets) {
          if (bucket.resetAt <= now) buckets.delete(id);
        }
      }
      const current = buckets.get(key);
      if (!current || current.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }
      if (current.count >= limit) return false;
      current.count += 1;
      return true;
    },
    size(): number {
      return buckets.size;
    },
  };
}
