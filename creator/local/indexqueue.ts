import { inspectURLs, sitemaps } from "./_gsc";
import { stateOf } from "./_audit_index";
import { allRows } from "./_search_store";
import { siteBase } from "./_site";
import { publishIndex } from "./_delivery_reports";
import { L } from "./_i18n";
export const remote = ["run", "inspect"];

export const parseList = (v: any): any[] => {
  try {
    return Array.isArray(v) ? v : JSON.parse(v || "[]");
  } catch {
    return [];
  }
};
export function pageKey(value: string) {
  const u = new URL(value);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password)
    throw new Error("Invalid site URL");
  u.hash = "";
  return u.href;
}
export function priority(a: any, b: any) {
  const rank = (r: any) =>
    r.inspected_at && Date.now() - Date.parse(r.inspected_at) > 14 * 86400000
      ? -1
      : !r.inspected_at
        ? 0
        : r.state !== "indexed"
          ? 1
          : r.changed_at > r.inspected_at
            ? 2
            : 3;
  return (
    rank(a) - rank(b) ||
    String(a.inspected_at || "").localeCompare(String(b.inspected_at || "")) ||
    (b.impressions || 0) - (a.impressions || 0)
  );
}

/** CAS reservation is durable before the API call; failed/interrupted requests still consume budget. */
export async function reserve(
  ctx: any,
  property: string,
  wanted: number,
  manual: boolean,
) {
  const date = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Los_Angeles",
  });
  const path = `.annulo-search/quota-${encodeURIComponent(property)}-${date}.json`;
  for (let retry = 0; retry < 8; retry++) {
    const stat = await ctx.fs.stat(path);
    const old = stat
      ? JSON.parse(await ctx.fs.read(path))
      : { used: 0, minute: 0, minute_used: 0 };
    const minute = Math.floor(Date.now() / 60000);
    const minuteUsed = old.minute === minute ? old.minute_used : 0;
    const count = Math.max(
      0,
      Math.min(wanted, (manual ? 1950 : 1800) - old.used, 500 - minuteUsed),
    );
    if (!count) {
      if (old.used >= (manual ? 1950 : 1800)) return 0;
      await ctx.sleep(60000 - (Date.now() % 60000));
      continue;
    }
    try {
      await ctx.fs.write(
        path,
        JSON.stringify({
          used: old.used + count,
          minute,
          minute_used: minuteUsed + count,
        }),
        stat ? { etag: stat.etag } : { create: true },
      );
      return count;
    } catch (e: any) {
      if (e?.code !== "PRECONDITION") throw e;
    }
  }
  throw new Error(
    L(
      ctx,
      "收录检查正在进行，请稍后重试",
      "Index checks are busy. Retry shortly.",
    ),
  );
}

async function discover(ctx: any, ch: any) {
  const base = await siteBase(ch, ctx);
  if (!base || /\.preview\./i.test(base)) return;
  const origin = new URL(base).origin;
  const old = allRows(ctx, "index_status", { channel_id: ch.id });
  const known = new Map(old.map((r) => [pageKey(r.page), r]));
  const add = (url: string, more: any = {}) => {
    let page: string;
    try {
      page = pageKey(url);
      if (new URL(page).origin !== origin) return;
    } catch {
      return;
    }
    const row = known.get(page);
    if (row) {
      ctx.db.update("index_status", row.id, more);
      Object.assign(row, more);
    } else
      known.set(
        page,
        ctx.db.insert("index_status", {
          channel_id: ch.id,
          page,
          discovered_at: new Date().toISOString(),
          ...more,
        }),
      );
  };
  add(base);
  const seen = new Set<string>();
  const visit = async (url: string, depth = 0): Promise<void> => {
    if (seen.has(url) || depth > 5 || seen.size >= 200) return;
    if (new URL(url).origin !== origin) return;
    seen.add(url);
    const response: any = await fetch(url);
    if (!response.ok || response.truncated)
      throw new Error(`Sitemap ${response.status}: ${url}`);
    const xml = await response.text();
    if (/<sitemapindex/i.test(xml)) {
      for (const m of xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi))
        await visit(m[1].trim().replace(/&amp;/g, "&"), depth + 1);
    } else
      for (const m of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
        const loc = /<loc>\s*([^<]+)\s*<\/loc>/i.exec(m[1])?.[1];
        const lastmod = /<lastmod>\s*([^<]+)\s*<\/lastmod>/i.exec(m[1])?.[1];
        if (loc)
          add(loc.trim().replace(/&amp;/g, "&"), {
            in_sitemap: true,
            ...(lastmod && Number.isFinite(Date.parse(lastmod))
              ? { changed_at: new Date(lastmod).toISOString() }
              : {}),
          });
      }
  };
  const maps = await sitemaps(ctx, ch.gsc_property);
  for (const url of maps.length
    ? maps.map((m) => m.path)
    : [origin + "/sitemap.xml"]) {
    try {
      await visit(url);
    } catch (e: any) {
      ctx.log(e.message);
    }
  }
  for (const r of allRows(ctx, "search_pages", { channel_id: ch.id }))
    add(r.page, {
      impressions: r.impressions,
      ever_impressions:
        (r.impressions || 0) > 0 || !!known.get(r.page)?.ever_impressions,
    });
  for (const r of allRows(ctx, "site_changes", { channel_id: ch.id }))
    for (const url of parseList(r.pages)) {
      const previous = known.get(url);
      if (!previous?.changed_at || r.live_at > previous.changed_at)
        add(url, { changed_at: r.live_at });
    }
}

async function check(ctx: any, ch: any, rows: any[], manual = false) {
  let checked = 0,
    failed = 0;
  for (let offset = 0; offset < rows.length;) {
    const n = await reserve(
      ctx,
      ch.gsc_property,
      Math.min(100, rows.length - offset),
      manual,
    );
    if (!n) break;
    const batch = rows.slice(offset, offset + n);
    offset += n;
    ctx.progress({
      done: checked,
      total: rows.length,
      message: L(ctx, "正在检查 Google 收录", "Checking Google indexing"),
    });
    const results = await inspectURLs(
      ctx,
      ch.gsc_property,
      batch.map((r) => r.page),
    );
    let blocked = false;
    for (let i = 0; i < results.length; i++) {
      const r = results[i],
        at = new Date().toISOString();
      if (!r.result?.verdict) {
        failed++;
        ctx.db.update("index_status", batch[i].id, {
          attempted_at: at,
          error:
            r.error ||
            L(
              ctx,
              "Google 未返回检查结论",
              "Google returned no inspection verdict",
            ),
        });
        blocked ||= [401, 403, 429].includes(r.status || 0);
        continue;
      }
      const body = {
        state: stateOf(r.result),
        coverage: String(r.result.coverageState || ""),
        verdict: String(r.result.verdict || ""),
        inspected_at: at,
        attempted_at: at,
        error: "",
        google_canonical: String(r.result.googleCanonical || ""),
        user_canonical: String(r.result.userCanonical || ""),
        last_crawl: String(r.result.lastCrawlTime || ""),
      };
      ctx.db.update("index_status", batch[i].id, body);
      checked++;
    }
    if (blocked) break;
  }
  const rowsNow = allRows(ctx, "index_status", { channel_id: ch.id });
  const indexed = rowsNow.filter(
    (r) => r.inspected_at && r.state === "indexed",
  ).length;
  const inspected = rowsNow.filter((r) => r.inspected_at).length;
  ctx.db.insert("index_runs", {
    channel_id: ch.id,
    checked_at: new Date().toISOString(),
    indexed,
    not_indexed: inspected - indexed,
    unknown: rowsNow.length - inspected,
    checked,
    failed,
  });
  await publishIndex(ctx, ch, failed);
  return { checked, failed, remaining: rows.length - checked - failed };
}

export async function run(input: { channel_id?: string }, ctx: any) {
  const channels = allRows(ctx, "channels").filter(
    (ch) =>
      ch.gsc_property &&
      !ch.gsc_link_disabled &&
      (!input?.channel_id || input.channel_id === ch.id),
  );
  const list = [];
  for (const ch of channels) {
    await discover(ctx, ch);
    const base = await siteBase(ch, ctx);
    if (!base || /\.preview\./i.test(base)) continue;
    const origin = new URL(base).origin;
    const rows = allRows(ctx, "index_status", { channel_id: ch.id })
      .filter(r => { try { return new URL(r.page).origin === origin } catch { return false } })
      .filter(
        (r) =>
          !r.attempted_at ||
          Date.now() - Date.parse(r.attempted_at) >= 86400000,
      )
      .sort(priority);
    list.push({
      channel_id: ch.id,
      ...(await check(ctx, ch, rows.slice(0, 1800))),
    });
  }
  return { list };
}

export async function inspect(
  input: { channel_id: string; page: string },
  ctx: any,
) {
  const ch = ctx.db.get("channels", input.channel_id);
  if (!ch?.gsc_property || ch.gsc_link_disabled)
    throw new Error(
      L(ctx, "请先关联 Search Console", "Link Search Console first"),
    );
  const base = await siteBase(ch, ctx),
    page = pageKey(input.page);
  if (!base || new URL(page).origin !== new URL(base).origin)
    throw new Error(L(ctx, "请选择本站网址", "Choose a URL on this site"));
  const row =
    ctx.db.query("index_status", {
      where: { channel_id: ch.id, page },
      limit: 1,
    }).list[0] || ctx.db.insert("index_status", { channel_id: ch.id, page });
  return check(ctx, ch, [row], true);
}

export function list(input: { channel_id: string }, ctx: any) {
  return {
    pages: allRows(ctx, "index_status", { channel_id: input.channel_id }),
    runs: allRows(ctx, "index_runs", { channel_id: input.channel_id }).sort(
      (a, b) => a.checked_at.localeCompare(b.checked_at),
    ),
  };
}
