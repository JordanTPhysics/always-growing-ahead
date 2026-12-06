"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  type ChartOptions,
} from "chart.js";
import { Line } from "react-chartjs-2";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

type DayRow = {
  day: string;
  visits: number;
  signups: number;
  bounces: number;
};

type ChartColors = {
  text: string;
  muted: string;
  border: string;
  surface: string;
  visits: string;
  signups: string;
  bounces: string;
};

const FALLBACK_COLORS: ChartColors = {
  text: "#0c0a02",
  muted: "#95b8a3",
  border: "#1f6b4a",
  surface: "#ffffff",
  visits: "#0b4824",
  signups: "#a97c1c",
  bounces: "#9b2c2c",
};

function cssColor(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function withAlpha(color: string, alpha: number) {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return color;
  const value = Number.parseInt(match[1], 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function formatDay(day: string, locale: string) {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

function useChartColors() {
  const [colors, setColors] = useState<ChartColors>(FALLBACK_COLORS);

  useEffect(() => {
    function read() {
      setColors({
        text: cssColor("--text", FALLBACK_COLORS.text),
        muted: cssColor("--muted", FALLBACK_COLORS.muted),
        border: cssColor("--border", FALLBACK_COLORS.border),
        surface: cssColor("--surface", FALLBACK_COLORS.surface),
        visits: cssColor("--background", FALLBACK_COLORS.visits),
        signups: cssColor("--foreground", FALLBACK_COLORS.signups),
        bounces: cssColor("--danger", FALLBACK_COLORS.bounces),
      });
    }
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  return colors;
}

function chartOptions(title: string, colors: ChartColors): ChartOptions<"line"> {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: title,
        color: colors.text,
        align: "start",
        font: { size: 16, weight: 600 },
        padding: { bottom: 12 },
      },
      tooltip: {
        backgroundColor: colors.surface,
        titleColor: colors.text,
        bodyColor: colors.text,
        borderColor: colors.border,
        borderWidth: 1,
        displayColors: false,
      },
    },
    scales: {
      x: {
        ticks: { color: colors.muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 5 },
        grid: { color: withAlpha(colors.border, 0.25) },
        border: { color: colors.border },
      },
      y: {
        beginAtZero: true,
        ticks: { color: colors.muted, precision: 0 },
        grid: { color: withAlpha(colors.border, 0.25) },
        border: { color: colors.border },
      },
    },
  };
}

function DailyLineChart({
  title,
  labels,
  values,
  color,
  colors,
}: {
  title: string;
  labels: string[];
  values: number[];
  color: string;
  colors: ChartColors;
}) {
  const data = useMemo(
    () => ({
      labels,
      datasets: [
        {
          label: title,
          data: values,
          borderColor: color,
          backgroundColor: withAlpha(color, 0.16),
          pointBackgroundColor: color,
          pointBorderColor: color,
          pointRadius: values.length > 45 ? 0 : 3,
          pointHoverRadius: 4,
          borderWidth: 2,
          tension: 0.25,
          fill: true,
        },
      ],
    }),
    [color, labels, title, values]
  );

  return (
    <div className="h-72 min-w-0">
      <Line options={chartOptions(title, colors)} data={data} />
    </div>
  );
}

export function DailyAnalyticsCharts({
  daily,
  labels,
}: {
  daily: DayRow[];
  labels: { visits: string; signups: string; bounces: string };
}) {
  const locale = useLocale();
  const colors = useChartColors();
  const dayLabels = daily.map((row) => formatDay(row.day, locale));

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      <DailyLineChart
        title={labels.visits}
        labels={dayLabels}
        values={daily.map((row) => row.visits)}
        color={colors.visits}
        colors={colors}
      />
      <DailyLineChart
        title={labels.signups}
        labels={dayLabels}
        values={daily.map((row) => row.signups)}
        color={colors.signups}
        colors={colors}
      />
      <DailyLineChart
        title={labels.bounces}
        labels={dayLabels}
        values={daily.map((row) => row.bounces)}
        color={colors.bounces}
        colors={colors}
      />
    </div>
  );
}
