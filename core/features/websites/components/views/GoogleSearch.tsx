import { useEffect, useState } from "react";
import { runLocal, isSite } from "../../lib/shuttle";
import { tr } from "../../lib/i18n";
import { csv, download, workbook, type Sheet } from "../../lib/search-export";
import { Button, Notice, PageHeader, Skeleton, inputCls } from "../ui";
import SitePicker from "../SitePicker";
import Select from "../Select";
import { LinkProperty } from "./Search";
import { openUrl } from "../UrlDrawer";
import type { Ctx } from "./types";
const metrics = ["clicks", "impressions", "ctr", "position"];
const colors = ["#2563eb", "#8b5cf6", "#0d9488", "#d97706"];
const dimensions = ["query", "page", "country", "device", "date"];
const format = (key: string, n: number) =>
  key === "ctr"
    ? (n * 100).toFixed(2) + "%"
    : key === "position"
      ? n.toFixed(1)
      : n.toLocaleString();
export default function GoogleSearch({
  ctx,
  params,
  setParam,
}: {
  ctx: Ctx;
  params: Record<string, string>;
  setParam: (k: string, v: string) => void;
}) {
  const sites = ctx.channels.filter(isSite),
    channel = sites.find((c) => c.id === params.channel) || sites[0];
  const latest = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  const [start, setStart] = useState(
      params.gsc_start ||
        new Date(Date.parse(latest) - 27 * 86400000).toISOString().slice(0, 10),
    ),
    [end, setEnd] = useState(params.gsc_end || latest);
  const [period, setPeriod] = useState({ start, end }),
    [compare, setCompare] = useState(true),
    [active, setActive] = useState(metrics),
    [tab, setTab] = useState("query"),
    [filters, setFilters] = useState<Record<string, string>>({}),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [page, setPage] = useState(0),
    [revision, refresh] = useState(0);
  useEffect(() => {
    setFilters({});
    setData(null);
    setPage(0);
  }, [channel?.id]);
  useEffect(() => {
    if (!channel?.gsc_property || channel.gsc_link_disabled) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    runLocal("gsc.range", { channel_id: channel.id, ...period, ...filters })
      .then((r) => {
        if (!cancelled) setData(r);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    channel?.id,
    channel?.gsc_property,
    channel?.gsc_link_disabled,
    period,
    filters,
    revision,
  ]);
  useEffect(() => setPage(0), [tab, data]);
  const label = (d: string) => tr("console." + d);
  const sheet = (d: string): Sheet => ({
    name: label(d),
    rows: [
      [
        label(d),
        ...metrics.map((m) => tr("search." + m)),
        ...metrics.map((m) => tr("console.previous") + " " + tr("search." + m)),
      ],
      ...(data?.tables[d] || []).map((r: any) => {
        const previous = data.previous_tables[d].find(
          (p: any) => p[d] === r[d],
        );
        return [
          r[d],
          ...metrics.map((m) => r[m]),
          ...metrics.map((m) => previous?.[m] ?? 0),
        ];
      }),
    ],
  });
  const summary: Sheet = {
    name: tr("console.summary"),
    rows: [
      [tr("console.date"), period.start, period.end],
      ...Object.entries(filters).map(([k, v]) => [label(k), v]),
      ...metrics.map((m) => [
        tr("search." + m),
        data?.totals[m],
        data?.prev[m],
      ]),
      [tr("console.scope")],
    ],
  };
  const rows = data?.tables[tab] || [],
    daily = data?.tables.date || [],
    previous = data?.previous_tables.date || [];
  return (
    <div className="space-y-5">
      <PageHeader title={tr("nav.search")} desc={tr("console.search_desc")} />
      <SitePicker
        sites={sites}
        value={channel?.id || ""}
        onChange={(id) => setParam("channel", id)}
      />
      {!channel ? (
        <Notice>{tr("search.no_site")}</Notice>
      ) : !channel.gsc_property || channel.gsc_link_disabled ? (
        <LinkProperty channel={channel} onLinked={() => ctx.reloadChannels()} />
      ) : (
        <>
          <form
            className="flex flex-wrap items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setPeriod({ start, end });
            }}
          >
            <input
              aria-label={tr("console.start")}
              type="date"
              max={end}
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className={inputCls + " !w-40"}
            />
            <span>—</span>
            <input
              aria-label={tr("console.end")}
              type="date"
              min={start}
              max={latest}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className={inputCls + " !w-40"}
            />
            <Button type="submit" variant="outline">
              {tr("console.apply")}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={compare}
                onChange={(e) => setCompare(e.target.checked)}
              />
              {tr("console.compare")}
            </label>
            <Button type="button" variant="outline" onClick={() => refresh(r => r + 1)}>{tr("common.refresh")}</Button>
            {["country", "device"].map((d) => (
              <Select
                variant="inline"
                className="w-44"
                key={d}
                value={filters[d] || ""}
                onChange={(v) => setFilters((f) => ({ ...f, [d]: v }))}
                title={label(d)}
                options={[
                  { value: "", label: label(d) + ": " + tr("console.all") },
                  ...(data?.tables[d] || []).map((r: any) => ({
                    value: r[d],
                    label: r[d],
                  })),
                ]}
              />
            ))}
          </form>
          <div className="flex flex-wrap gap-2">
            {Object.entries(filters)
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <Button
                  key={k}
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setFilters((f) => {
                      const next = { ...f };
                      delete next[k];
                      return next;
                    })
                  }
                >
                  {label(k)}: {v} ×
                </Button>
              ))}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          {loading && (
            <p role="status" className="text-sm text-muted-foreground">
              {tr("console.loading")}
            </p>
          )}
          {!data && !error ? (
            <Skeleton className="h-64" />
          ) : (
            data && (
              <div
                className={
                  loading
                    ? "pointer-events-none opacity-50 space-y-5"
                    : "space-y-5"
                }
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {metrics.map((m, i) => (
                    <button
                      key={m}
                      aria-pressed={active.includes(m)}
                      onClick={() =>
                        setActive((a) =>
                          a.includes(m) ? a.filter((k) => k !== m) : [...a, m],
                        )
                      }
                      className="rounded-xl border p-5 text-left"
                      style={{
                        color: colors[i],
                        borderColor: active.includes(m)
                          ? colors[i] + "55"
                          : undefined,
                        background: active.includes(m)
                          ? colors[i] + "08"
                          : undefined,
                      }}
                    >
                      <div className="flex justify-between text-xs">
                        {tr("search." + m)}
                        <span>{active.includes(m) ? "✓" : "○"}</span>
                      </div>
                      <div className="my-2 text-3xl font-semibold">
                        {format(m, data.totals[m])}
                      </div>
                      {compare && (
                        <div className="text-xs">
                          {tr("console.previous")}: {format(m, data.prev[m])}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
                <section className="rounded-xl border bg-background p-5">
                  <h3 className="font-semibold">{tr("console.trend")}</h3>
                  <p className="text-xs text-muted-foreground">
                    {period.start} — {period.end}
                    {compare && ` / ${data.prev_start} — ${data.prev_end}`}
                  </p>
                  <svg
                    viewBox="0 0 1000 230"
                    role="img"
                    aria-label={tr("console.trend")}
                    className="my-4 w-full"
                  >
                    {[0, 1, 2, 3, 4].map((i) => (
                      <line
                        key={i}
                        x1="0"
                        x2="1000"
                        y1={i * 50 + 10}
                        y2={i * 50 + 10}
                        stroke="currentColor"
                        opacity="0.08"
                      />
                    ))}
                    {metrics
                      .filter((m) => active.includes(m))
                      .map((m) => {
                        const max = Math.max(
                          1,
                          ...daily.map((r: any) => r[m]),
                          ...(compare ? previous.map((r: any) => r[m]) : []),
                        );
                        const path = (rs: any[]) =>
                          rs
                            .map(
                              (r: any, i: number) =>
                                `${i ? "L" : "M"}${(i * 1000) / Math.max(1, daily.length - 1)},${210 - (r[m] / max) * 200}`,
                            )
                            .join(" ");
                        return (
                          <g key={m}>
                            <path
                              d={path(daily)}
                              fill="none"
                              stroke={colors[metrics.indexOf(m)]}
                              strokeWidth="2.5"
                            />
                            {compare && (
                              <path
                                d={path(previous)}
                                fill="none"
                                stroke={colors[metrics.indexOf(m)]}
                                strokeWidth="1.5"
                                strokeDasharray="6 5"
                                opacity="0.5"
                              />
                            )}
                          </g>
                        );
                      })}
                    {(data.changes || []).map((change: any) => {
                      const x =
                        ((Date.parse(change.live_at.slice(0, 10)) -
                          Date.parse(period.start)) /
                          Math.max(
                            86400000,
                            Date.parse(period.end) - Date.parse(period.start),
                          )) *
                        1000;
                      return (
                        <g key={change.id}>
                          <title>
                            {change.live_at.slice(0, 10)}: {change.title}
                          </title>
                          <line
                            x1={x}
                            x2={x}
                            y1="10"
                            y2="210"
                            stroke="currentColor"
                            opacity=".35"
                            strokeDasharray="3 5"
                          />
                          <circle cx={x} cy="210" r="4" fill="currentColor" />
                        </g>
                      );
                    })}
                  </svg>
                  <p className="text-xs text-muted-foreground">
                    {tr("console.chart_scale")} ·{" "}
                    {metrics
                      .filter((m) => active.includes(m))
                      .map(
                        (m) =>
                          `${tr("search." + m)} 0–${format(m, Math.max(0, ...daily.map((r: any) => r[m]), ...(compare ? previous.map((r: any) => r[m]) : [])))}`,
                      )
                      .join(" / ")}
                  </p>
                </section>
                <section className="overflow-hidden rounded-xl border bg-background">
                  <div className="flex flex-wrap justify-between gap-3 border-b p-4">
                    <div className="flex flex-wrap gap-4">
                      {dimensions.map((d) => (
                        <button
                          key={d}
                          className={
                            tab === d
                              ? "font-semibold text-primary-text"
                              : "text-muted-foreground"
                          }
                          onClick={() => setTab(d)}
                        >
                          {label(d)}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => download(tab + ".csv", csv(sheet(tab)))}
                      >
                        CSV
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          download(
                            "google-search.xlsx",
                            workbook([summary, ...dimensions.map(sheet)]),
                          )
                        }
                      >
                        Excel
                      </Button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/40 text-muted-foreground">
                        <tr>
                          <th className="p-4 text-left">{label(tab)}</th>
                          {metrics.map((m) => (
                            <th className="p-4 text-right" key={m}>
                              {tr("search." + m)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows
                          .slice(page * 50, (page + 1) * 50)
                          .map((r: any) => {
                            const prev = data.previous_tables[tab].find(
                              (p: any) => p[tab] === r[tab],
                            );
                            return (
                              <tr
                                key={r[tab]}
                                className="border-t hover:bg-muted/20"
                              >
                                <td className="max-w-md break-all p-4">
                                  <button
                                    className="text-left text-primary-text"
                                    onClick={() =>
                                      tab === "page"
                                        ? openUrl(channel.id, r.page)
                                        : tab === "date"
                                          ? (setStart(r.date),
                                            setEnd(r.date),
                                            setPeriod({
                                              start: r.date,
                                              end: r.date,
                                            }))
                                          : setFilters((f) => ({
                                              ...f,
                                              [tab]: r[tab],
                                            }))
                                    }
                                  >
                                    {r[tab]}
                                  </button>
                                  {tab === "page" && (
                                    <button
                                      className="ml-2 text-xs text-muted-foreground"
                                      onClick={() =>
                                        setFilters((f) => ({
                                          ...f,
                                          page: r.page,
                                        }))
                                      }
                                    >
                                      {tr("console.filter")}
                                    </button>
                                  )}
                                </td>
                                {metrics.map((m) => (
                                  <td
                                    key={m}
                                    className="p-4 text-right tabular-nums"
                                  >
                                    {format(m, r[m])}
                                    {compare && (
                                      <div className="text-xs text-muted-foreground">
                                        {tr("console.previous")}:{" "}
                                        {format(m, prev?.[m] ?? 0)}
                                      </div>
                                    )}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                  {!rows.length && (
                    <p className="p-6 text-sm text-muted-foreground">
                      {tr("console.empty")}
                    </p>
                  )}
                  <div className="flex justify-between border-t p-3 text-xs text-muted-foreground">
                    <span>
                      {rows.length} {tr("console.rows")}
                    </span>
                    <div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!page}
                        onClick={() => setPage((p) => p - 1)}
                      >
                        ‹
                      </Button>
                      {page + 1} / {Math.max(1, Math.ceil(rows.length / 50))}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={(page + 1) * 50 >= rows.length}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        ›
                      </Button>
                    </div>
                  </div>
                </section>
                <p className="text-xs text-muted-foreground">
                  {tr("console.scope")}
                  {data.truncated && " " + tr("console.truncated")}
                </p>
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
