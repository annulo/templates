import { allRows } from "./_search_store";
const parse = (s: any): any[] => {
  try {
    return JSON.parse(s || "[]");
  } catch {
    return [];
  }
};
export function get(input: { channel_id: string; page: string }, ctx: any) {
  const where = { channel_id: input.channel_id };
  const includes = (r: any) => parse(r.pages).includes(input.page);
  return {
    index:
      ctx.db.query("index_status", {
        where: { ...where, page: input.page },
        limit: 1,
      }).list[0] || null,
    issues: allRows(ctx, "site_issues", where).filter((r: any) => !r.check?.startsWith("index_") && includes(r)),
    changes: allRows(ctx, "site_changes", where).filter(includes),
    citations: allRows(ctx, "geo_results", where).filter((r) =>
      parse(r.cited_urls).includes(input.page),
    ),
  };
}
