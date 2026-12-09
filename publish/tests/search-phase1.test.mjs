import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const root = new URL("../../core/features/websites/", import.meta.url);
async function source(path, prefix = "") {
  const s = fs
    .readFileSync(new URL(path, root), "utf8")
    .replace(/^import .*$/gm, "");
  return import(
    "data:text/javascript;base64," +
      Buffer.from(stripTypeScriptTypes(prefix + "\n" + s)).toString("base64")
  );
}
const audit = await source(
  "local/audit.ts",
  "const isEn=()=>false; const L=(ctx,zh)=>zh;",
);
const index = await source("local/_audit_index.ts");
const store = await source(
  "local/_search_store.ts",
  "const DAY=86400000; const ymd=t=>new Date(t).toISOString().slice(0,10);",
);
const exp = await source("lib/search-export.ts");
const queue = await source("local/indexqueue.ts");
test("negative indexing verdict never becomes indexed through substring match", () => {
  assert.equal(
    index.stateOf({
      verdict: "NEUTRAL",
      coverageState: "Excluded by noindex tag",
    }),
    "excluded",
  );
  assert.equal(
    index.stateOf({ verdict: "NEUTRAL", coverageState: "Page is not indexed" }),
    "excluded",
  );
  assert.equal(
    index.stateOf({ verdict: "PASS", coverageState: "Submitted and indexed" }),
    "indexed",
  );
  assert.equal(
    index.stateOf({ coverageState: "Crawled - currently not indexed" }),
    "crawled",
  );
});
test("noindex type rules and sitemap/traffic evidence", () => {
  assert.equal(audit.pageType("https://example.com/products/chair"), "product");
  assert.equal(audit.pageType("https://example.com/privacy"), "utility");
  assert.equal(audit.pageType("https://example.com/x42"), "unknown");
  assert.equal(audit.noindexSeverity("utility", false, false), null);
  assert.equal(audit.noindexSeverity("utility", true, false), "high");
  assert.equal(audit.noindexSeverity("unknown", false, true), "high");
  assert.equal(audit.noindexSeverity("unknown", false, false), "medium");
  assert.equal(audit.noindexSeverity("product", false, false), "high");
});
test("page ignore does not ignore siblings and restore is per-page", () => {
  const row = {
    id: "i",
    pages: '["https://a/one","https://a/two"]',
    status: "open",
  };
  const ctx = {
    db: { get: () => row, update: (t, id, p) => Object.assign(row, p) },
  };
  audit.ignorePage({ id: "i", page: "https://a/one" }, ctx);
  assert.equal(row.status, "open");
  assert.deepEqual(JSON.parse(row.ignored_pages), ["https://a/one"]);
  audit.ignorePage({ id: "i", page: "https://a/two" }, ctx);
  assert.equal(row.status, "ignored");
  audit.ignorePage({ id: "i", page: "https://a/one", undo: true }, ctx);
  assert.equal(row.status, "open");
});
test("retention is calendar sixteen months, including short months", () => {
  assert.equal(store.historyStart("2026-12-06"), "2025-08-06");
  assert.equal(store.historyStart("2026-06-30"), "2025-02-28");
});
test("cursor walks more than 1000 rows", () => {
  const ctx = {
    db: {
      query: (_, o) =>
        o.cursor
          ? { list: [{ id: 2 }], next_cursor: "" }
          : { list: [{ id: 1 }], next_cursor: "next" },
    },
  };
  assert.equal(store.allRows(ctx, "t").length, 2);
});
test("queue prioritizes unseen and preserves URL path case/query identity", () => {
  const rows = [
    { page: "old", state: "indexed", inspected_at: "2026-12-01" },
    { page: "new" },
    { page: "excluded", state: "excluded", inspected_at: "2026-12-02" },
  ].sort(queue.priority);
  assert.deepEqual(
    rows.map((r) => r.page),
    ["new", "excluded", "old"],
  );
  assert.equal(
    queue.pageKey("https://example.com/Case?q=1#x"),
    "https://example.com/Case?q=1",
  );
});
test("CSV has BOM, escapes quotes and neutralizes spreadsheet formulas; Excel is OOXML ZIP", () => {
  assert.equal(
    exp.csv({ name: "x", rows: [["=1+1", 'a"b', 12]] }),
    '\ufeff"\'=1+1","a""b","12"',
  );
  const bytes = exp.workbook([
    { name: "汇总", rows: [["=1+1", 12]] },
    { name: "网页", rows: [["https://example.com"]] },
  ]);
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  const txt = new TextDecoder().decode(bytes);
  assert.match(txt, /sheet2.xml/);
  assert.match(txt, /inlineStr/);
  assert.doesNotMatch(txt, /<f>/);
});
test("quota reservations include failures and retain manual headroom", async () => {
  let record = null,
    tag = 0;
  const ctx = {
    fs: {
      stat: () => (record ? { etag: String(tag) } : null),
      read: () => JSON.stringify(record),
      write: (p, text, opts) => {
        assert.ok(opts.create || opts.etag === String(tag));
        record = JSON.parse(text);
        tag++;
        return { etag: String(tag) };
      },
    },
  };
  assert.equal(
    await queue.reserve(ctx, "sc-domain:example.com", 100, false),
    100,
  );
  record.used = 1799;
  record.minute_used = 0;
  assert.equal(
    await queue.reserve(ctx, "sc-domain:example.com", 100, false),
    1,
  );
  assert.equal(
    await queue.reserve(ctx, "sc-domain:example.com", 100, false),
    0,
  );
  assert.equal(
    await queue.reserve(ctx, "sc-domain:example.com", 100, true),
    100,
  );
  assert.equal(
    await queue.reserve(ctx, "sc-domain:example.com", 100, true),
    50,
  );
  assert.equal(await queue.reserve(ctx, "sc-domain:example.com", 100, true), 0);
});
test("inspection failure does not invent a fresh record from search impressions", async () => {
  const fn = await source(
    "local/_audit_index.ts",
    "const isEn=()=>false; const L=(ctx,zh)=>zh; const flushReports=async()=>{}; const sitemaps=async()=>[];",
  );
  const ctx = {
    db: { get: () => ({}), query: () => ({ list: [], next_cursor: "" }) },
    log() {},
  };
  const result = await fn.indexChecks(
    { id: "c", gsc_property: "sc-domain:example.com" },
    [
      {
        url: "https://example.com/x",
        html: true,
        status: 200,
        robots: "",
        links: [],
        text_chars: 200,
      },
    ],
    "https://example.com",
    ctx,
  );
  assert.equal(result.summary.checked, 0);
  assert.equal(result.summary.by_state.indexed, undefined);
  assert.equal(
    result.found.some((f) => f.check.startsWith("index_")),
    false,
  );
});
test("daily detail upserts full dimensional identity and removes stale/zero rows only after success", async () => {
  const api = await source(
    "local/_search_store.ts",
    "const DAY=86400000; const ymd=t=>new Date(t).toISOString().slice(0,10); const query=(...args)=>globalThis.__phaseQuery(...args);",
  );
  const data = {
    search_query_daily: [],
    search_sync_days: [],
    search_daily: [],
  };
  let seq = 0;
  const ctx = {
    db: {
      query: (t, o) => ({
        list: data[t]
          .filter(
            (r) =>
              Object.entries(o.where || {}).every(([k, v]) => r[k] === v) &&
              (!o.filter || o.filter.every((f) => r[f.field] < f.value)),
          )
          .slice(0, o.limit),
        next_cursor: "",
      }),
      insert: (t, r) => {
        const row = { ...r, id: String(++seq) };
        data[t].push(row);
        return row;
      },
      update: (t, id, r) =>
        Object.assign(
          data[t].find((x) => x.id === id),
          r,
        ),
      delete: (t, id) => {
        data[t] = data[t].filter((x) => x.id !== id);
      },
    },
  };
  globalThis.__phaseQuery = async () => [
    {
      keys: ["https://a/", "q", "usa", "DESKTOP"],
      clicks: 1,
      impressions: 5,
      ctr: 0.2,
      position: 2,
    },
    {
      keys: ["https://a/", "q", "gbr", "MOBILE"],
      clicks: 0,
      impressions: 3,
      ctr: 0,
      position: 5,
    },
    {
      keys: ["https://a/", "zero", "usa", "MOBILE"],
      clicks: 0,
      impressions: 0,
      ctr: 0,
      position: 0,
    },
  ];
  await api.syncDetails(ctx, "c", "sc-domain:a", "2026-12-01");
  assert.equal(data.search_query_daily.length, 28);
  assert.equal(data.search_sync_days.length, 14);
  globalThis.__phaseQuery = async () => {
    throw Error("quota");
  };
  await assert.rejects(
    () => api.syncDetails(ctx, "c", "sc-domain:a", "2026-12-01"),
    /quota/,
  );
  assert.equal(data.search_query_daily.length, 28);
  globalThis.__phaseQuery = async () => [];
  await api.syncDetails(ctx, "c", "sc-domain:a", "2026-12-01");
  assert.equal(data.search_query_daily.length, 14);
  delete globalThis.__phaseQuery;
});

const metrics = await source("lib/search-metrics.ts");
test("all five dimensions aggregate identical keys with weighted rank and calculated CTR", () => {
  for (const dimension of ["query", "page", "country", "device", "date"]) {
    const rows = metrics.dimensionRows([
      {keys:["same"], clicks:0, impressions:1, position:28},
      {keys:["same"], clicks:2, impressions:5, position:22},
    ], dimension);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], {[dimension]:"same", clicks:2, impressions:6, ctr:2/6, position:23});
  }
});
test("GSC query identities preserve simplified and traditional characters", () => {
  assert.equal(metrics.dimensionRows(["10人圆桌尺寸", "10人圓桌尺寸"].map(q=>({keys:[q],clicks:0,impressions:1,position:5})), "query").length, 2);
});
test("missing data stays missing in cards, tables, exports and chart, while observed zero remains zero", () => {
  const absent = metrics.aggregateMetrics([]);
  for (const key of ["clicks", "impressions", "ctr", "position"]) {
    assert.equal(absent[key], null);
    assert.equal(metrics.formatMetric(key, absent[key]), "—");
    assert.equal(metrics.exportMetric(absent[key]), "—");
    assert.equal(metrics.formatMetric(key, undefined), "—");
  }
  const zero = metrics.aggregateMetrics([{keys:[],clicks:0,impressions:5,position:12}]);
  assert.equal(metrics.formatMetric("ctr",zero.ctr), "0.00%");
  assert.equal(metrics.exportMetric(zero.clicks), 0);
  assert.deepEqual(metrics.aggregateMetrics([{keys:[],clicks:0,impressions:0,position:0}]), absent);
  assert.equal(metrics.metricPath([{position:10},{position:null},{position:20}],"position",20), "M0,110  M1000,10");
});
