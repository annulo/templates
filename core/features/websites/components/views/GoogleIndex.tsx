import { siteURL } from "../../lib/format";
import { useEffect, useState } from "react";
import { runLocal, isSite } from "../../lib/shuttle";
import { tr } from "../../lib/i18n";
import { csv, download, workbook } from "../../lib/search-export";
import { Button, Notice, PageHeader, Skeleton, inputCls } from "../ui";
import SitePicker from "../SitePicker";
import RunButton from "../RunButton";
import TrendChart from "../charts/TrendChart";
import { openUrl } from "../UrlDrawer";
import type { Ctx } from "./types";
export default function GoogleIndex({
  ctx,
  params,
  setParam,
}: {
  ctx: Ctx;
  params: Record<string, string>;
  setParam: (k: string, v: string) => void;
}) {
  const sites = ctx.channels.filter(isSite),
    ch = sites.find((c) => c.id === params.channel) || sites[0];
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [revision, rev] = useState(0),
    [query, setQuery] = useState(""),
    [reason, setReason] = useState(""),
    [page, setPage] = useState(0);
  useEffect(() => {
    if (!ch) return;
    let cancel = false;
    setData(null);
    setError("");
    runLocal("indexqueue.list", { channel_id: ch.id })
      .then((r) => {
        if (!cancel) setData(r);
      })
      .catch((e) => {
        if (!cancel) setError(e.message);
      });
    return () => {
      cancel = true;
    };
  }, [ch?.id, ctx.rev, revision]);
  useEffect(() => {
    setReason("");
    setQuery("");
    setPage(0);
  }, [ch?.id]);
  useEffect(() => setPage(0), [query, reason]);
  const rows = data?.pages || [],
    indexed = rows.filter((r: any) => r.inspected_at && r.state === "indexed"),
    not = rows.filter((r: any) => r.inspected_at && r.state !== "indexed"),
    unknown = rows.filter((r: any) => !r.inspected_at);
  const groups = [
    ...new Set<string>(not.map((r: any) => r.coverage || r.state)),
  ];
  const filtered = rows.filter(
    (r: any) =>
      (!query || r.page.toLowerCase().includes(query.toLowerCase())) &&
      (!reason ||
        (reason === "indexed"
          ? r.state === "indexed"
          : reason === "unchecked"
            ? !r.inspected_at
            : reason === "not_indexed"
              ? r.inspected_at && r.state !== "indexed"
              : (r.coverage || r.state) === reason)),
  );
  const sheet = {
    name: tr("nav.indexing"),
    rows: [
      [
        tr("console.page"),
        tr("console.state"),
        tr("console.reason"),
        tr("console.checked_at"),
      ],
      ...filtered.map((r: any) => [
        r.page,
        r.state || tr("console.unchecked"),
        r.coverage,
        r.inspected_at,
      ]),
    ],
  };
  return (
    <div className="space-y-5">
      <PageHeader title={tr("nav.indexing")} />
      <SitePicker
        sites={sites}
        value={ch?.id || ""}
        onChange={(id) => setParam("channel", id)}
      />
      {!ch ? (
        <Notice>{tr("search.no_site")}</Notice>
      ) : (
        <>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim()) {
                try {
                  openUrl(ch.id, new URL(query, siteURL(ch)).href);
                } catch {
                  setError(tr("console.invalid_url"));
                }
              }
            }}
          >
            <input
              aria-label={tr("console.url_search")}
              placeholder={tr("console.url_search")}
              className={inputCls + " flex-1"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button type="submit">{tr("console.details")}</Button>
          </form>
          {error && <Notice tone="error">{error}</Notice>}
          {!data ? (
            <Skeleton className="h-64" />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ["indexed", indexed.length],
                  ["not_indexed", not.length],
                  ["unchecked", unknown.length],
                ].map(([k, n]) => (
                  <button
                    key={k}
                    className="rounded-xl border p-5 text-left"
                    onClick={() => setReason(String(k))}
                  >
                    <p className="text-sm text-muted-foreground">
                      {tr("console." + k)}
                    </p>
                    <p className="mt-2 text-3xl font-semibold">{n}</p>
                  </button>
                ))}
              </div>
              <section className="rounded-xl border p-5">
                <div className="flex justify-between">
                  <h3 className="font-semibold">{tr("console.index_trend")}</h3>
                  <RunButton
                    inline
                    fn="indexqueue.run"
                    input={{ channel_id: ch.id }}
                    onDone={() => rev((v) => v + 1)}
                  >
                    {tr("console.run_queue")}
                  </RunButton>
                </div>
                <TrendChart
                  days={data.runs.map((r: any) => r.checked_at.slice(0, 10))}
                  series={[
                    {
                      name: tr("console.indexed"),
                      color: "#10b981",
                      values: data.runs.map((r: any) => r.indexed),
                    },
                    {
                      name: tr("console.not_indexed"),
                      color: "#64748b",
                      values: data.runs.map((r: any) => r.not_indexed),
                    },
                  ]}
                />
              </section>
              {!reason && !query && (
                <section className="rounded-xl border p-5">
                  <h3 className="mb-4 font-semibold">
                    {tr("console.reasons")}
                  </h3>
                  <Button size="sm" variant="outline" onClick={() => download("index-reasons.csv", csv({name: tr("console.reasons"), rows: [[tr("console.reason"), tr("console.rows")], ...groups.map(g => [g, not.filter((r:any) => (r.coverage || r.state) === g).length])]}))}>CSV</Button>
                  {groups.map((g) => (
                    <button
                      key={g}
                      className="flex w-full justify-between border-t py-3 text-left text-sm"
                      onClick={() => setReason(g)}
                    >
                      <span>{g}</span>
                      <span>
                        {
                          not.filter((r: any) => (r.coverage || r.state) === g)
                            .length
                        }{" "}
                        ›
                      </span>
                    </button>
                  ))}
                </section>
              )}
              <section className="overflow-hidden rounded-xl border">
                <div className="flex flex-wrap justify-between gap-3 p-4">
                  <h3>
                    {reason || tr("console.page")}
                    {reason && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setReason("")}
                      >
                        ×
                      </Button>
                    )}
                  </h3>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => download("indexing.csv", csv(sheet))}
                    >
                      CSV
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        download(
                          "indexing.xlsx",
                          workbook([
                            {
                              name: tr("console.summary"),
                              rows: [
                                [tr("console.indexed"), indexed.length],
                                [tr("console.not_indexed"), not.length],
                                [tr("console.unchecked"), unknown.length],
                              ],
                            },
                            sheet,
                            {
                              name: tr("console.reasons"),
                              rows: groups.map((g) => [
                                g,
                                not.filter(
                                  (r: any) => (r.coverage || r.state) === g,
                                ).length,
                              ]),
                            },
                          ]),
                        )
                      }
                    >
                      Excel
                    </Button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <tbody>
                      {filtered
                        .slice(page * 50, (page + 1) * 50)
                        .map((r: any) => (
                          <tr key={r.id} className="border-t">
                            <td className="break-all p-4">
                              <button
                                className="text-left text-primary-text"
                                onClick={() => openUrl(ch.id, r.page)}
                              >
                                {r.page}
                              </button>
                            </td>
                            <td className="p-4">
                              {r.inspected_at
                                ? r.coverage
                                : tr("console.unchecked")}
                            </td>
                            <td className="whitespace-nowrap p-4 text-muted-foreground">
                              {r.inspected_at?.slice(0, 10) || "—"}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {!filtered.length && (
                  <p className="p-5">{tr("console.empty")}</p>
                )}
                <div className="flex justify-end gap-3 border-t p-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!page}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    ‹
                  </Button>
                  {page + 1} / {Math.max(1, Math.ceil(filtered.length / 50))}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={(page + 1) * 50 >= filtered.length}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    ›
                  </Button>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
