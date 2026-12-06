export const CLICK_NAMES = [
  "home_find_work",
  "home_hire",
  "home_education",
  "home_marketplace",
  "nav_find_work",
  "nav_hire",
  "nav_education",
  "nav_marketplace",
  "nav_pricing",
  "search_submit",
  "sign_in_submit",
  "sign_in_google",
  "sign_up_submit",
  "pricing_free_start",
  "pricing_worker_subscribe",
  "pricing_employer_subscribe",
  "near_me_jobs",
  "near_me_workers",
  "contact_reveal_job",
  "contact_reveal_worker",
  "favourite_add",
  "favourite_remove",
] as const;

export type ClickName = (typeof CLICK_NAMES)[number];

const ALLOWED = new Set<string>(CLICK_NAMES);

export function isClickName(value: string): value is ClickName {
  return ALLOWED.has(value);
}
