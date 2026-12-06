"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
import { DailyAnalyticsCharts } from "@/components/admin/daily-analytics-charts";
import {
  DASHBOARD_REFRESH_MS,
  SIGNED_UP_MARKER,
  type JourneySegment,
} from "@/lib/analytics/journey/constants";

type Rate = number | null;

type Report = {
  unavailable?: boolean;
  from: string;
  to: string;
  locale: string;
  segment: string;
  generatedAt: string;
  lastFinalisedAt: string | null;
  backlog: boolean;
  liveWarning: boolean;
  activeSessions: number;
  visits: number;
  signups: number;
  accountsCreated: number;
  guestVisits: number;
  newSignupVisits: number;
  signupRate: Rate;
  bounceRate: Rate;
  bounces: number;
  segmentVisits: Record<JourneySegment, number>;
  daily: { day: string; visits: number; signups: number; bounces: number; bounceRate: Rate }[];
  journeys: {
    total: number;
    page: number;
    pageSize: number;
    rows: { route: string; truncated: boolean; visits: number; share: Rate }[];
  };
  landings: { page: string; visits: number; bounces: number; bounceRate: Rate }[];
  exits: { page: string; visits: number; truncatedVisits: number }[];
  pages: Record<JourneySegment, { page: string; views: number; visits: number }[]>;
  clicks: Record<
    JourneySegment,
    { page: string; element: string; clicks: number; visits: number }[]
  >;
};

const SEGMENTS: JourneySegment[] = ["guest", "new_signup", "account_holder"];

function formatPercent(value: Rate, noData: string): string {
  if (value == null || Number.isNaN(value)) return noData;
  return `${(value * 100).toFixed(1)}%`;
}

function formatWhen(value: string | null, never: string): string {
  if (!value) return never;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return never;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function routeLabel(route: string, signedUp: string): string {
  return route
    .split(" > ")
    .map((step) => (step === SIGNED_UP_MARKER ? signedUp : step))
    .join(" > ");
}

export function AdminVisitsPanel() {
  const t = useTranslations("admin");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [segment, setSegment] = useState("all");
  const [locale, setLocale] = useState("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"visits" | "route">("visits");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const params = new URLSearchParams({
        segment,
        locale,
        sort,
        dir: direction,
        page: String(page),
      });
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (search) params.set("q", search);
      try {
        const response = await fetch(`/api/admin/analytics?${params.toString()}`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => null)) as Report | null;
        if (cancelled) return;
        if (!response.ok || !data) {
          setError(true);
          setReport(null);
          return;
        }
        setError(false);
        setReport(data);
        setFrom((current) => current || data.from);
        setTo((current) => current || data.to);
      } catch {
        if (!cancelled) {
          setError(true);
          setReport(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, DASHBOARD_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [from, to, segment, locale, search, sort, direction, page]);

  const noData = t("visits.noData");
  const pages = Math.max(1, Math.ceil((report?.journeys.total ?? 0) / 20));

  return (
    <div className="space-y-6">


      <div className="flex flex-wrap gap-3 text-sm">
        <label className="space-y-1">
          <span className="block text-muted">{t("visits.from")}</span>
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setPage(1);
              setFrom(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-muted">{t("visits.to")}</span>
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setPage(1);
              setTo(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-muted">{t("visits.segment")}</span>
          <select
            value={segment}
            onChange={(event) => {
              setPage(1);
              setSegment(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5"
          >
            <option value="all">{t("visits.all")}</option>
            <option value="guest">{t("visits.guest")}</option>
            <option value="new_signup">{t("visits.newSignup")}</option>
            <option value="account_holder">{t("visits.accountHolder")}</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-muted">{t("visits.language")}</span>
          <select
            value={locale}
            onChange={(event) => {
              setPage(1);
              setLocale(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5"
          >
            <option value="all">{t("visits.all")}</option>
            <option value="en">{t("visits.localeEn")}</option>
            <option value="ar">{t("visits.localeAr")}</option>
            <option value="ckb">{t("visits.localeCkb")}</option>
            <option value="und">{t("visits.localeUnd")}</option>
          </select>
        </label>
      </div>

      {error ? <p className="text-sm text-danger">{t("visits.loadFailed")}</p> : null}
      {report?.unavailable ? <p className="text-sm text-muted">{t("visits.unavailable")}</p> : null}
      {report?.backlog ? <p className="text-sm text-danger">{t("visits.backlog")}</p> : null}
      {report?.liveWarning ? <p className="text-sm text-danger">{t("visits.liveWarning")}</p> : null}
      {report ? (
        <p className="text-sm text-muted">
          {t("visits.lastFinalised", {
            time: formatWhen(report.lastFinalisedAt, t("visits.neverFinalised")),
          })}
        </p>
      ) : null}
      {loading && !report ? <p className="text-sm text-muted">{t("visits.loading")}</p> : null}

      {report && !report.unavailable ? (
        <>
          <Card elevation="nested" className="p-4">
            <h2 className="text-lg font-semibold">{t("visits.daily")}</h2>
            <div className="mt-4">
              <DailyAnalyticsCharts
                daily={report.daily}
                labels={{
                  visits: t("visits.visits"),
                  signups: t("visits.signups"),
                  bounces: t("visits.bounces"),
                }}
              />
            </div>
          </Card>

          <Card elevation="nested" className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">{t("visits.journeys")}</h2>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                setPage(1);
                setSearch(query);
              }}
            >
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("visits.journeySearch")}
                className="min-w-48 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
              />
              <button type="submit" className="rounded-md border border-border px-3 py-1.5 text-sm">
                {t("visits.search")}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1.5 text-sm"
                onClick={() => {
                  setPage(1);
                  setSort("visits");
                  setDirection((current) =>
                    sort === "visits" && current === "desc" ? "asc" : "desc"
                  );
                }}
              >
                {t("visits.sortVisits")}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1.5 text-sm"
                onClick={() => {
                  setPage(1);
                  setSort("route");
                  setDirection((current) =>
                    sort === "route" && current === "asc" ? "desc" : "asc"
                  );
                }}
              >
                {t("visits.sortRoute")}
              </button>
            </form>
            {report.journeys.rows.length === 0 ? (
              <p className="text-sm text-muted">{t("visits.empty")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-muted">
                      <th className="py-2 pe-3 text-start">{t("visits.route")}</th>
                      <th className="py-2 pe-3 text-start">{t("visits.visits")}</th>
                      <th className="py-2 text-start">{t("visits.share")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.journeys.rows.map((row) => (
                      <tr key={`${row.route}:${row.truncated}`} className="border-t border-border">
                        <td className="py-2 pe-3">
                          {routeLabel(row.route, t("visits.signedUp"))}
                          {row.truncated ? (
                            <span className="ms-2 text-xs text-muted">{t("visits.truncated")}</span>
                          ) : null}
                        </td>
                        <td className="py-2 pe-3">{row.visits}</td>
                        <td className="py-2">{formatPercent(row.share, noData)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center gap-3 text-sm">
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1.5 disabled:opacity-50"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {t("visits.previous")}
              </button>
              <span>{t("visits.page", { page, pages })}</span>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1.5 disabled:opacity-50"
                disabled={page >= pages}
                onClick={() => setPage((current) => current + 1)}
              >
                {t("visits.next")}
              </button>
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card elevation="nested" className="overflow-x-auto p-4">
              <h2 className="text-lg font-semibold">{t("visits.landings")}</h2>
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="text-muted">
                    <th className="py-2 pe-3 text-start">{t("visits.route")}</th>
                    <th className="py-2 pe-3 text-start">{t("visits.visits")}</th>
                    <th className="py-2 text-start">{t("visits.bounceRate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.landings.map((row) => (
                    <tr key={row.page} className="border-t border-border">
                      <td className="py-2 pe-3">{row.page}</td>
                      <td className="py-2 pe-3">{row.visits}</td>
                      <td className="py-2">
                        {formatPercent(row.bounceRate, noData)} ({row.bounces} / {row.visits})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card elevation="nested" className="overflow-x-auto p-4">
              <h2 className="text-lg font-semibold">{t("visits.exits")}</h2>
              <p className="mt-1 text-xs text-muted">{t("visits.exitNote")}</p>
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="text-muted">
                    <th className="py-2 pe-3 text-start">{t("visits.route")}</th>
                    <th className="py-2 text-start">{t("visits.ended")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.exits.map((row) => (
                    <tr key={row.page} className="border-t border-border">
                      <td className="py-2 pe-3">
                        {row.page}
                        {row.truncatedVisits > 0 ? (
                          <span className="ms-2 text-xs text-muted">
                            {t("visits.truncated")} {row.truncatedVisits}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2">{row.visits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <Card elevation="nested" className="space-y-4 p-4">
            <h2 className="text-lg font-semibold">{t("visits.comparison")}</h2>
            <p className="text-xs text-muted">{t("visits.comparisonNote")}</p>
            <div className="grid gap-4 lg:grid-cols-3">
              {SEGMENTS.map((key) => (
                <div key={key} className="space-y-3">
                  <h3 className="font-medium">{t(`visits.${segmentKey(key)}`)}</h3>
                  <p className="text-xs text-muted">
                    {t("visits.visits")}: {report.segmentVisits[key]}
                  </p>
                  <h4 className="text-sm font-medium">{t("visits.pages")}</h4>
                  <ul className="space-y-1 text-sm">
                    {report.pages[key].length === 0 ? (
                      <li className="text-muted">{t("visits.empty")}</li>
                    ) : (
                      report.pages[key].map((row) => (
                        <li key={row.page}>
                          {row.page}: {row.views} {t("visits.views")}, {row.visits}{" "}
                          {t("visits.visits")} (
                          {formatPercent(
                            report.segmentVisits[key] > 0
                              ? row.visits / report.segmentVisits[key]
                              : null,
                            noData
                          )}
                          )
                        </li>
                      ))
                    )}
                  </ul>
                  <h4 className="text-sm font-medium">{t("visits.clicks")}</h4>
                  <ul className="space-y-1 text-sm">
                    {report.clicks[key].length === 0 ? (
                      <li className="text-muted">{t("visits.empty")}</li>
                    ) : (
                      report.clicks[key].map((row) => (
                        <li key={`${row.page}:${row.element}`}>
                          {row.element} ({row.page}): {row.clicks} (
                          {formatPercent(
                            report.segmentVisits[key] > 0
                              ? row.visits / report.segmentVisits[key]
                              : null,
                            noData
                          )}
                          )
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function segmentKey(segment: JourneySegment): "guest" | "newSignup" | "accountHolder" {
  if (segment === "new_signup") return "newSignup";
  if (segment === "account_holder") return "accountHolder";
  return "guest";
}
