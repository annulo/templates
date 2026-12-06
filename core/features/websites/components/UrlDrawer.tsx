import { formatMetric, exportMetric } from "../lib/search-metrics";
import { siteURL } from "../lib/format";
import { useEffect, useState } from "react";
import { runLocal, type Channel } from "../lib/shuttle";
import { tr } from "../lib/i18n";
import { Button, Notice, Skeleton } from "./ui";
import RunButton from "./RunButton";
import { csv, download, workbook } from "../lib/search-export";
export const openUrl = (channel: string, page: string) =>
  window.dispatchEvent(
    new CustomEvent("annulo:url-detail", { detail: { channel, page } }),
  );
export default function UrlDrawer({ channels }: { channels: Channel[] }) {
  const [target, setTarget] = useState<{
    channel: string;
    page: string;
  } | null>(null);
  const [data, setData] = useState<any>(null),
    [search, setSearch] = useState<any>(null),
    [error, setError] = useState(""),
    [revision, rev] = useState(0);
  useEffect(() => {
    const open = (e: Event) => setTarget((e as CustomEvent).detail);
    window.addEventListener("annulo:url-detail", open);
    return () => window.removeEventListener("annulo:url-detail", open);
  }, []);
  useEffect(() => {
    if (!target) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTarget(null);
      if (e.key === "Tab") {
        const nodes = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button:not(:disabled), [role="dialog"] a[href]'));
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [target]);
  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setData(null);
    setSearch(null);
    setError("");
    const end = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10),
      start = new Date(Date.parse(end) - 27 * 86400000)
        .toISOString()
        .slice(0, 10);
    runLocal("url_detail.get", {
      channel_id: target.channel,
      page: target.page,
    })
      .then((r) => {
        if (!cancelled) setData(r);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    runLocal("gsc.range", {
      channel_id: target.channel,
      page: target.page,
      start,
      end,
    })
      .then((r) => {
        if (!cancelled) setSearch(r);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [target, revision]);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.button !== 0
      )
        return;
      const anchor = (e.target as Element)?.closest(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (!anchor || anchor.closest('[role="dialog"]')) return;
      let url: URL;
      try {
        url = new URL(anchor.href);
        if (!/^https?:$/.test(url.protocol)) return;
      } catch {
        return;
      }
      const ch = channels.find((c) => {
        try {
          return new URL(siteURL(c)).origin === url.origin;
        } catch {
          return false;
        }
      });
      if (!ch) return;
      e.preventDefault();
      e.stopPropagation();
      setTarget({ channel: ch.id, page: url.href });
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [channels]);
  if (!target) return null;
  const queries = search?.tables?.query || [],
    sheet = {
      name: tr("console.query"),
      rows: [
        [
          tr("console.query"),
          tr("search.clicks"),
          tr("search.impressions"),
          tr("search.ctr"),
          tr("search.position"),
        ],
        ...queries.map((r: any) => [
          r.query,
          exportMetric(r.clicks),
          exportMetric(r.impressions),
          exportMetric(r.ctr),
          exportMetric(r.position),
        ]),
      ],
    };
  return (
    <div
      className="fixed inset-0 z-50 bg-black/25"
      onClick={() => setTarget(null)}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={tr("console.url_detail")}
        className="absolute inset-y-0 right-0 w-full max-w-2xl overflow-auto border-l border-border bg-background p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between gap-4">
          <h2 className="text-xl font-semibold">{tr("console.url_detail")}</h2>
          <Button
            autoFocus
            variant="ghost"
            onClick={() => setTarget(null)}
            aria-label={tr("console.close")}
          >
            ×
          </Button>
        </div>
        <a
          href={target.page}
          target="_blank"
          rel="noreferrer"
          className="my-4 block break-all text-sm text-primary-text"
        >
          {target.page} ↗
        </a>
        {error && <Notice tone="error">{error}</Notice>}
        {!data ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-6">
            <section className="rounded-xl border p-4">
              <h3 className="font-semibold">{tr("nav.indexing")}</h3>
              <p>
                {data.index?.inspected_at
                  ? tr(
                      data.index.state === "indexed"
                        ? "console.indexed"
                        : "console.not_indexed",
                    )
                  : tr("console.unchecked")}
              </p>
              <p className="text-sm text-muted-foreground">
                {data.index?.coverage} · {data.index?.inspected_at}
              </p>
              <p className="break-all text-xs">
                {data.index?.google_canonical}
              </p>
              <RunButton
                inline
                fn="indexqueue.inspect"
                input={{ channel_id: target.channel, page: target.page }}
                onDone={() => rev((v) => v + 1)}
              >
                {tr("console.inspect_now")}
              </RunButton>
            </section>
            <section>
              <h3 className="font-semibold">{tr("nav.search")}</h3>
              {search && (
                <p>
                  {search.start} — {search.end} · {search.totals.clicks}{" "}
                  {tr("search.clicks")} · {search.totals.impressions}{" "}
                  {tr("search.impressions")}
                </p>
              )}
              <div className="my-2 flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => download("queries.csv", csv(sheet))}
                >
                  CSV
                </Button>
                <Button
                  variant="outline"
                  onClick={() => download("queries.xlsx", workbook([{name: tr("console.summary"), rows: [[target.page], [search?.start, search?.end], [tr("search.clicks"), search?.totals.clicks], [tr("search.impressions"), search?.totals.impressions]]}, sheet]))}
                >
                  Excel
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {tr("console.scope")}
              </p>
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-sm">
                  <tbody>
                    {queries.map((r: any) => (
                      <tr key={r.query} className="border-b">
                        <td className="py-2">{r.query}</td>
                        <td>{r.clicks}</td>
                        <td>{r.impressions}</td><td>{formatMetric("ctr", r.ctr)}</td><td>{formatMetric("position", r.position)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {(["citations", "issues", "changes"] as const).map((k) => (
              <section key={k}>
                <h3 className="mb-2 font-semibold">{tr("console." + k)}</h3>
                {!data[k].length ? (
                  <p className="text-sm text-muted-foreground">
                    {tr("console.empty")}
                  </p>
                ) : (
                  data[k].map((r: any) => (
                    <div key={r.id} className="mb-2 rounded border p-3 text-sm">
                      <strong>{r.title || r.question}</strong>
                      <p>
                        {r.engine || r.status} · {r.live_at || r.created_at}
                      </p>
                      <p>{r.answer_excerpt || r.detail || r.summary}</p>
                      {r.review_at && (
                        <p>
                          {tr("console.review_at")}: {r.review_at} · {r.verdict}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </section>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
