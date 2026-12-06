import { after } from "next/server";
import {
  FINALISE_BATCH,
  FINALISE_MIN_INTERVAL_MS,
} from "@/lib/analytics/journey/constants";
import {
  countIdleSessions,
  finaliseIdleSessions,
} from "@/lib/db/repositories/journey-analytics";

let lastScheduled = 0;

/**
 * Finalise at most once every few minutes, after the response is sent.
 * If nobody sends a visit event and nobody opens the dashboard, idle rows stay
 * until the next one of those happens.
 */
export function scheduleFinalise(): void {
  const now = Date.now();
  if (now - lastScheduled < FINALISE_MIN_INTERVAL_MS) return;
  lastScheduled = now;
  try {
    after(() => {
      void finaliseIdleSessions(FINALISE_BATCH).catch(() => {
        console.error("journey analytics finalise failed");
      });
    });
  } catch {
    // The dashboard runs the same finalise when it is opened.
  }
}

/** Process every idle visit, in bounded batches, without holding the page open for long. */
export async function drainForDashboard(): Promise<boolean> {
  const started = Date.now();
  let rounds = 0;
  while (Date.now() - started < 2000 && rounds < 15) {
    rounds += 1;
    try {
      const result = await finaliseIdleSessions(100);
      if (!result.acquired) return true;
      if (result.processed < 100) break;
    } catch {
      console.error("journey analytics finalise failed");
      return true;
    }
  }
  try {
    return (await countIdleSessions()) > 0;
  } catch {
    console.error("journey analytics finalise failed");
    return true;
  }
}
