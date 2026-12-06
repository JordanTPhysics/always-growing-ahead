/** Visit statistics. These names are not secret; the cookie values are random. */
export const VISIT_COOKIE = "aga_visit";
export const CHOICE_COOKIE = "aga_visit_choice";

export const SESSION_TTL_SECONDS = 30 * 60;
export const IDLE_BEFORE_FINALISE_MS = 35 * 60 * 1000;
export const LIVE_ROW_WARNING_MS = 24 * 60 * 60 * 1000;
export const RETENTION_MONTHS = 18;
export const JOURNEY_STEP_CAP = 50;
export const SIGNED_UP_MARKER = "Signed up";
export const FINALISE_LOCK = "aga_journey_finalise";
export const FINALISE_BATCH = 200;
export const FINALISE_MIN_INTERVAL_MS = 5 * 60 * 1000;
export const DASHBOARD_REFRESH_MS = 15 * 60 * 1000;
export const BODY_LIMIT_BYTES = 2048;
export const CHOICE_OFF_SECONDS = 400 * 24 * 60 * 60;
export const CHOICE_SHOWN_SECONDS = 180 * 24 * 60 * 60;
export const ENGAGED_VISIBLE_MS = 10_000;

export const LOCALES = ["en", "ar", "ckb"] as const;
export type JourneyLocale = (typeof LOCALES)[number];
export type StoredLocale = JourneyLocale | "und";

export const SEGMENTS = ["guest", "new_signup", "account_holder"] as const;
export type JourneySegment = (typeof SEGMENTS)[number];
