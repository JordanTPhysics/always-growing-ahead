"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import { useTranslations } from "next-intl";
import { FiSearch } from "react-icons/fi";
import { Button } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/forms";
import { useRouter } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";

const headerCircleClassName =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-white/40 text-white transition-colors hover:bg-white/15";

const mobileSearchQuery = "(max-width: 639px)";

function goToSearch(router: ReturnType<typeof useRouter>, value: string) {
  const query = value.trim();
  if (!query) return false;
  router.push(`/search?q=${encodeURIComponent(query)}`);
  return true;
}

export function SiteSearchForm({ initialQuery = "" }: { initialQuery?: string }) {
  const t = useTranslations("search");
  const router = useRouter();
  const inputId = useId();
  const [value, setValue] = useState(initialQuery);

  useEffect(() => {
    setValue(initialQuery);
  }, [initialQuery]);

  return (
    <form
      role="search"
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(event) => {
        event.preventDefault();
        goToSearch(router, value);
      }}
    >
      <label className="sr-only" htmlFor={inputId}>
        {t("label")}
      </label>
      <input
        id={inputId}
        name="q"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t("placeholder")}
        className={inputClassName}
        autoComplete="off"
      />
      <Button type="submit" data-analytics="search_submit" className="w-full sm:w-auto">
        {t("submit")}
      </Button>
    </form>
  );
}

function HeaderSearchFields({
  inputId,
  inputRef,
  value,
  onValueChange,
}: {
  inputId: string;
  inputRef: Ref<HTMLInputElement>;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const t = useTranslations("search");

  return (
    <>
      <label className="sr-only" htmlFor={inputId}>
        {t("label")}
      </label>
      <input
        id={inputId}
        name="q"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={t("placeholder")}
        ref={inputRef}
        className={cn(inputClassName, "h-10 min-w-0 flex-1")}
        autoComplete="off"
      />
      <Button type="submit" size="sm" data-analytics="search_submit" className="shrink-0">
        {t("submit")}
      </Button>
    </>
  );
}

export function HeaderSearch() {
  const t = useTranslations("search");
  const router = useRouter();
  const panelId = useId();
  const inputId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [anchorTop, setAnchorTop] = useState(0);

  function placeMobilePanel() {
    const header = rootRef.current?.closest("header");
    if (!header) return;
    setAnchorTop(header.getBoundingClientRect().bottom);
  }

  useEffect(() => {
    if (!open) return;
    const narrow = window.matchMedia(mobileSearchQuery).matches;
    (narrow ? mobileInputRef : desktopInputRef).current?.focus();
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;

    function place() {
      const header = rootRef.current?.closest("header");
      if (!header) return;
      setAnchorTop(header.getBoundingClientRect().bottom);
    }

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (goToSearch(router, value)) setOpen(false);
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className={headerCircleClassName}
        aria-expanded={open}
        aria-controls={`${panelId}-mobile ${panelId}-desktop`}
        aria-label={t("label")}
        onClick={() => {
          placeMobilePanel();
          setOpen((current) => !current);
        }}
      >
        <FiSearch className="size-5" aria-hidden />
      </button>

      <div
        id={`${panelId}-mobile`}
        style={{ top: anchorTop }}
        className={cn(
          "fixed inset-x-0 z-30 grid overflow-hidden transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:hidden",
          open
            ? "grid-rows-[1fr] opacity-100"
            : "pointer-events-none grid-rows-[0fr] opacity-0",
        )}
        aria-hidden={!open}
        inert={!open ? true : undefined}
      >
        <div className="min-h-0 overflow-hidden">
          <form
            role="search"
            className="flex w-full items-center gap-2 border-b border-border bg-surface px-4 py-3 text-text shadow-panel"
            onSubmit={submitSearch}
          >
            <HeaderSearchFields
              inputId={`${inputId}-mobile`}
              inputRef={mobileInputRef}
              value={value}
              onValueChange={setValue}
            />
          </form>
        </div>
      </div>

      <div
        id={`${panelId}-desktop`}
        className={cn(
          "absolute end-0 top-full z-30 mt-2 hidden w-80 max-w-[calc(100vw-2rem)] transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none sm:grid",
          open
            ? "grid-rows-[1fr] opacity-100"
            : "pointer-events-none grid-rows-[0fr] opacity-0",
        )}
        aria-hidden={!open}
        inert={!open ? true : undefined}
      >
        <div className="min-h-0 overflow-hidden">
          <form
            role="search"
            className="flex gap-2 rounded-md border border-border bg-surface p-2 text-text shadow-panel"
            onSubmit={submitSearch}
          >
            <HeaderSearchFields
              inputId={`${inputId}-desktop`}
              inputRef={desktopInputRef}
              value={value}
              onValueChange={setValue}
            />
          </form>
        </div>
      </div>
    </div>
  );
}
