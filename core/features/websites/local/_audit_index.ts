import { flushReports } from './_delivery_reports'
// Technical audit reads persisted inspection results; indexqueue.run owns daily collection.
// Historical impressions never imply current indexing. Unknown URLs stay unknown.

import { isEn, L } from './_i18n'
import { sitemaps } from './_gsc'

type P = { url: string; html: boolean; status: number; robots: string; text_chars: number; links: string[] }
type Found = { check: string; severity: 'high' | 'medium' | 'low'; title: string; detail: string; pages: string[] }
export type IndexState = 'indexed' | 'crawled' | 'discovered' | 'unknown' | 'duplicate' | 'alternate' | 'excluded'
/** 这次体检的收录概况：存进 audit_runs.index，报告里用 */
export type IndexSummary = { pages: number; checked: number; inspected_now: number; by_state: Partial<Record<IndexState, number>>; sitemaps: { path: string; submitted: number; last_read: string; errors: number }[] }

const pathKey = (u: string) => {
  try { const url = new URL(u); url.hash = ''; return url.href } catch { return u }
}

/** Search Console 给的 coverageState（英文原话）归成几类 */
export function stateOf(r: any): IndexState {
  const c = String(r?.coverageState ?? '')
  if (r?.verdict === 'PASS') return 'indexed'
  if (/alternate page with proper canonical/i.test(c)) return 'alternate'
  if (/duplicate|canonical/i.test(c)) return 'duplicate'
  if (/crawled.*not indexed/i.test(c)) return 'crawled'
  if (/discovered.*not indexed/i.test(c)) return 'discovered'
  if (/unknown to google/i.test(c)) return 'unknown'
  if (r?.verdict === 'PASS' || (!/not indexed|excluded/i.test(c) && /indexed/i.test(c))) return 'indexed'
  return 'excluded'
}

/**
 * pages 是这次体检抓到的页面。返回体检问题和收录概况；读不到（授权失效、没权限）只记日志、返回空，不影响体检。dry 时查到的不写表；
 * complete：sitemap 全抓到了（没抓全时不说「站内平均几个页面链到它」，链到它的页面可能没抓到）
 */
export async function indexChecks(ch: { id: string; gsc_property?: string; gsc_link_disabled?: boolean }, pages: P[], root: string, ctx: any, dry = false, complete = true): Promise<{ found: Found[]; summary: IndexSummary | null }> {
  if (!ch.gsc_property || ch.gsc_link_disabled) return { found: [], summary: null }
  if (!dry) await flushReports(ctx, { ...ch, ...ctx.db.get('channels', ch.id) })
  const en = isEn(ctx)
  const property = ch.gsc_property
  // 能收录的页面才查：打不开的、noindex 的体检已经单独报了
  const want = pages.filter((p) => p.html && p.status < 400 && !/noindex/i.test(p.robots))
  if (!want.length) return { found: [], summary: null }

  const old = new Map<string, any>()
  let cursor = ''
  do {
    const result = ctx.db.query('index_status', { where: { channel_id: ch.id }, limit: 1000, cursor })
    for (const row of result.list) old.set(pathKey(row.page), row)
    cursor = result.next_cursor || ''
  } while (cursor)
  const inspected = 0
  const stateFor = (p: P): IndexState | null => old.get(pathKey(p.url))?.state ?? null
  const groups = new Map<IndexState, P[]>()
  for (const p of want) {
    const s = stateFor(p)
    if (s) groups.set(s, [...(groups.get(s) ?? []), p])
  }
  const by_state: Partial<Record<IndexState, number>> = {}
  for (const [s, ps] of groups) by_state[s] = ps.length

  const found: Found[] = []
  // sitemap 在 Search Console 里提交了没有
  let maps: IndexSummary['sitemaps'] = []
  try {
    const list = await sitemaps(ctx, property)
    maps = list.map((m: any) => ({
      path: String(m.path ?? ''),
      submitted: (m.contents ?? []).reduce((n: number, c: any) => n + Number(c.submitted ?? 0), 0),
      // contents[].indexed 谷歌已经不填了（总是 0），不用；收录看网址检查的结果
      last_read: String(m.lastDownloaded ?? ''),
      errors: Number(m.errors ?? 0),
    }))
    if (!list.length)
      found.push({ check: 'sitemap_unsubmitted', severity: 'medium', title: en ? 'No sitemap submitted to Google' : '没在 Search Console 提交 sitemap', pages: [root + '/'],
        detail: en ? `Search Console has no sitemap for ${property}. Submit ${root}/sitemap.xml under Sitemaps so Google finds new pages quickly.` : `Search Console 里 ${property} 还没有 sitemap。在「站点地图」里提交 ${root}/sitemap.xml，新页面 Google 才能很快发现。` })
    const bad = maps.filter((m) => m.errors > 0)
    if (bad.length)
      found.push({ check: 'sitemap_errors', severity: 'medium', title: en ? 'Google reports errors in the sitemap' : 'Google 读 sitemap 报错', pages: [root + '/'],
        detail: en ? `${bad.map((m) => `${m.path} (${m.errors} errors)`).join(', ')}. Open Sitemaps in Search Console for details and fix them.` : `${bad.map((m) => `${m.path}（${m.errors} 个错误）`).join('、')}。在 Search Console 的「站点地图」里看具体错误并修好。` })
  } catch (e: any) {
    ctx.log(L(ctx, '读不到 Search Console 的 sitemap：', "Couldn't read sitemaps from Search Console: ") + (e?.message ?? e))
  }

  return { found, summary: { pages: want.length, checked: [...groups.values()].reduce((n, g) => n + g.length, 0), inspected_now: inspected, by_state, sitemaps: maps } }
}
