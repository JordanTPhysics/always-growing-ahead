"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ENGAGED_VISIBLE_MS } from "@/lib/analytics/journey/constants";
import { isClickName } from "@/lib/analytics/journey/clicks";
import { withVisitLock } from "@/lib/analytics/journey/lock";
import { classifyPath } from "@/lib/analytics/journey/page-key";
import { tickVisible, type VisibleClock } from "@/lib/analytics/journey/metrics";

type Choice = "off" | "shown" | null;

type VisitStatsContextValue = {
  choice: Choice;
  save: (action: "dismiss" | "off" | "on") => Promise<boolean>;
};

const VisitStatsContext = createContext<VisitStatsContextValue | null>(null);

let lastTrackedPath = "";
let pathGeneration = 0;
const pageIds = new Map<string, string>();

function pageEventId(path: string): string {
  if (path !== lastTrackedPath) {
    lastTrackedPath = path;
    pathGeneration += 1;
  }
  const key = `${pathGeneration}:${path}`;
  const existing = pageIds.get(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  pageIds.set(key, created);
  return created;
}

function postEvent(body: Record<string, unknown>) {
  return fetch("/api/analytics/journey", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => undefined);
}

export function VisitStats({
  initialChoice,
  children,
}: {
  initialChoice: Choice;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState<Choice>(initialChoice);

  async function save(action: "dismiss" | "off" | "on"): Promise<boolean> {
    const next: Choice = action === "off" ? "off" : "shown";
    const previous = choice;
    setChoice(next);
    try {
      const response = await fetch("/api/analytics/journey/choice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
        keepalive: true,
        credentials: "same-origin",
      });
      if (!response.ok) {
        setChoice(previous);
        return false;
      }
      return true;
    } catch {
      setChoice(previous);
      return false;
    }
  }

  return (
    <VisitStatsContext.Provider value={{ choice, save }}>
      {children}
      <VisitStatsNotice />
      <JourneyTracker />
    </VisitStatsContext.Provider>
  );
}

function VisitStatsNotice() {
  const stats = useContext(VisitStatsContext);
  const t = useTranslations("common");
  const [error, setError] = useState(false);
  const [hidden, setHidden] = useState(false);
  const choiceRef = useRef<Choice>(stats ? stats.choice : "off");
  const saveRef = useRef(stats?.save);

  useEffect(() => {
    choiceRef.current = stats ? stats.choice : "off";
    saveRef.current = stats?.save;
  });

  useEffect(() => {
    if (choiceRef.current !== null) return;
    const timer = window.setTimeout(() => {
      if (choiceRef.current !== null) return;
      void saveRef.current?.("dismiss");
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, []);

  if (!stats || stats.choice !== null || hidden) return null;

  return (
    <div
      role="region"
      aria-label={t("visitStats.privacyTitle")}
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] start-[max(1rem,env(safe-area-inset-left))] z-40 w-[min(18rem,calc(100vw-2rem))] rounded-md border border-border bg-surface p-3 text-sm text-text shadow-panel"
    >
      <p>{t("visitStats.notice")}</p>
      {error ? <p className="mt-2 text-danger">{t("visitStats.saveFailed")}</p> : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-md border border-border px-2 py-1 text-xs"
          onClick={() => {
            setHidden(true);
            void stats.save("off").then((ok) => {
              if (!ok) {
                setHidden(false);
                setError(true);
              }
            });
          }}
        >
          {t("visitStats.turnOff")}
        </button>
        <button
          type="button"
          className="rounded-md px-2 py-1 text-xs text-muted"
          onClick={() => {
            setHidden(true);
            void stats.save("dismiss").then((ok) => {
              if (!ok) {
                setHidden(false);
                setError(true);
              }
            });
          }}
        >
          {t("visitStats.dismiss")}
        </button>
      </div>
    </div>
  );
}

function JourneyTracker() {
  const stats = useContext(VisitStatsContext);
  const pathname = usePathname();
  const choice: Choice = stats ? stats.choice : "off";
  const choiceRef = useRef<Choice>(choice);

  useEffect(() => {
    choiceRef.current = choice;
  });

  useEffect(() => {
    if (choice === "off") return;
    if (!navigator.cookieEnabled) return;
    const path = window.location.pathname;
    const classified = classifyPath(path);
    if (classified.action === "drop") return;
    const id = pageEventId(path);
    void withVisitLock(() =>
      postEvent({
        id,
        type: "page_view",
        path,
        missing: classified.action === "unknown",
        t: Date.now(),
      })
    );
  }, [pathname, choice]);

  useEffect(() => {
    if (choice === "off") return;
    let clock: VisibleClock = { accumulatedMs: 0, runningSince: null };
    let firstPath: string | null = null;
    let sent = false;

    function sample() {
      if (choiceRef.current === "off" || sent || !navigator.cookieEnabled) return;
      const path = window.location.pathname;
      if (firstPath == null) firstPath = path;
      if (path !== firstPath) return;
      const visible = document.visibilityState === "visible";
      clock = tickVisible(clock, Date.now(), visible);
      if (clock.accumulatedMs < ENGAGED_VISIBLE_MS) return;
      sent = true;
      void postEvent({
        id: crypto.randomUUID(),
        type: "engaged",
        path,
        t: Date.now(),
      });
    }

    const onVisibility = () => sample();
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(sample, 1000);
    sample();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [choice]);

  useEffect(() => {
    if (choice === "off") return;
    function onClick(event: MouseEvent) {
      if (choiceRef.current === "off" || !navigator.cookieEnabled) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const marked = target.closest("[data-analytics]");
      const name = marked?.getAttribute("data-analytics") ?? "";
      if (!isClickName(name)) return;
      void postEvent({
        id: crypto.randomUUID(),
        type: "click",
        path: window.location.pathname,
        name,
        t: Date.now(),
      });
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [choice]);

  return null;
}

export function VisitStatsChoice() {
  const stats = useContext(VisitStatsContext);
  const t = useTranslations("common");
  const [error, setError] = useState(false);
  if (!stats) return null;
  const off = stats.choice === "off";

  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-foreground">{t("visitStats.privacyTitle")}</h3>
      <p>{t("visitStats.privacyBody")}</p>
      <p>{off ? t("visitStats.off") : t("visitStats.on")}</p>
      {error ? <p className="text-danger">{t("visitStats.saveFailed")}</p> : null}
      <button
        type="button"
        className="rounded-md border border-border px-3 py-1.5 text-sm"
        onClick={() => {
          setError(false);
          void stats.save(off ? "on" : "off").then((ok) => setError(!ok));
        }}
      >
        {off ? t("visitStats.turnOn") : t("visitStats.turnOff")}
      </button>
    </section>
  );
}
