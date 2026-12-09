import { query, DAY, ymd } from "./_gsc";

export function allRows(
  ctx: any,
  table: string,
  where: Record<string, any> = {},
  filter?: any,
): any[] {
  const rows: any[] = [];
  let cursor = "";
  do {
    const r = ctx.db.query(table, { where, filter, limit: 1000, cursor });
    rows.push(...r.list);
    cursor = r.next_cursor || "";
  } while (cursor);
  return rows;
}

export function historyStart(end: string): string {
  const d = new Date(end + "T00:00:00Z");
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 16);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return ymd(d.getTime());
}

/** Refresh recent days, then resume bounded historical backfill. Never replace a day until all requests succeed. */
export async function syncDetails(
  ctx: any,
  channel: string,
  property: string,
  end: string,
  pagePrefix?: string,
) {
  const start = historyStart(end);
  const marks = allRows(ctx, "search_sync_days", { channel_id: channel });
  const byDate = new Map(marks.map((r) => [r.date, r]));
  const dates: string[] = [];
  for (let t = Date.parse(end); t >= Date.parse(start); t -= DAY) {
    const date = ymd(t);
    if (t >= Date.parse(end) - 6 * DAY || !byDate.has(date)) dates.push(date);
    if (dates.length >= 14) break;
  }
  for (const date of dates) {
    const rows: any[] = [];
    // Google exposes top rows only; cap at its daily 50k export ceiling and disclose saturation.
    for (let startRow = 0; startRow < 50000; startRow += 25000) {
      const batch = await query(ctx, property, {
        start: date,
        end: date,
        dimensions: ["page", "query", "country", "device"],
        pagePrefix,
        rowLimit: 25000,
        startRow,
      });
      rows.push(...batch.filter((r) => r.impressions > 0));
      if (batch.length < 25000) break;
    }
    const key = (r: any) =>
      JSON.stringify([r.page, r.query, r.country, r.device]);
    const existing = allRows(ctx, "search_query_daily", {
      channel_id: channel,
      date,
    });
    const old = new Map(existing.map((r) => [key(r), r]));
    const seen = new Set<string>();
    for (const r of rows) {
      const body = {
        channel_id: channel,
        date,
        page: r.keys[0],
        query: r.keys[1],
        country: r.keys[2],
        device: r.keys[3],
        clicks: r.clicks,
        impressions: r.impressions,
        ctr: r.ctr,
        position: r.position,
      };
      const k = key(body);
      seen.add(k);
      if (old.has(k)) ctx.db.update("search_query_daily", old.get(k).id, body);
      else ctx.db.insert("search_query_daily", body);
    }
    for (const r of existing)
      if (!seen.has(key(r))) ctx.db.delete("search_query_daily", r.id);
    const body = {
      channel_id: channel,
      date,
      rows: rows.length,
      truncated: rows.length >= 50000,
      synced_at: new Date().toISOString(),
    };
    const mark = byDate.get(date);
    if (mark) ctx.db.update("search_sync_days", mark.id, body);
    else ctx.db.insert("search_sync_days", body);
  }
  for (const table of [
    "search_query_daily",
    "search_sync_days",
    "search_daily",
  ]) {
    // Read/delete a bounded page repeatedly: no offset skips as rows are removed.
    while (true) {
      const rows = ctx.db.query(table, {
        where: { channel_id: channel },
        filter: [{ field: "date", op: "lt", value: start }],
        limit: 1000,
      }).list;
      if (!rows.length) break;
      for (const row of rows) ctx.db.delete(table, row.id);
    }
  }
  return { days: dates.length, retention_start: start };
}
