import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// 竞品新页面值不值得跟（competitors.judge）、增长计划只收高相关的、「换一种改法」只给影响点击的改动
async function source(path, prefix = '') {
  const s = fs.readFileSync(new URL('../../core/features/' + path, import.meta.url), 'utf8').replace(/^import .*$/gm, '')
  return import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(prefix + '\n' + s)).toString('base64'))
}
globalThis.cvAsk = async () => []
const comp = await source('competitors/local/competitors.ts', `const L=(ctx,zh,en)=>en;const askJSON=(...a)=>globalThis.cvAsk(...a);const profile=()=>({name:'Pofung'});const projectBrief=p=>'Brief: '+p.name;const originsJson=(...l)=>JSON.stringify(l.flat());`)
const gsc = await source('websites/local/_gsc.ts')
globalThis.cvCtr = gsc.expectedCtr
globalThis.cvFix = await source('websites/local/_geo_fix.ts')
const growth = await source('plan/local/growth.ts', `const L=(ctx,zh,en)=>en;const expectedCtr=globalThis.cvCtr;const originsJson=(...l)=>JSON.stringify(l.flat());const createLanding=(x,ctx)=>ctx.db.insert('landing_pages',x);const {backfillCorrections}=globalThis.cvFix;const relinkGrowth=()=>0;`)

function context(seed = {}) {
  let n = 0
  const tables = structuredClone(seed)
  return {
    tables,
    db: {
      query(t, { where = {}, limit = 1000, cursor = '' } = {}) {
        const rows = (tables[t] || []).filter((r) => Object.entries(where).every(([k, v]) => r[k] === v))
        const offset = Number(cursor) || 0
        return { list: rows.slice(offset, offset + limit), next_cursor: rows.length > offset + limit ? String(offset + limit) : '' }
      },
      get: (t, id) => (tables[t] || []).find((r) => r.id === id),
      insert(t, r) {
        const row = { id: 'new-' + ++n, ...r }
        ;(tables[t] ??= []).push(row)
        return row
      },
      update(t, id, p) {
        const row = this.get(t, id)
        assert.ok(row, `${t}/${id}`)
        Object.assign(row, p)
        return row
      },
    },
  }
}
const today = new Date().toISOString()
const page = (id, extra = {}) => ({ id, competitor_id: 'c1', url: `https://rival.com/${id}`, kind: 'blog', is_new: true, first_seen: today, ...extra })

test('rules settle bulk, non-content and already-covered pages without the model; the rest go to the model once', async () => {
  let asked = 0
  globalThis.cvAsk = async (ctx, system, prompt) => {
    asked++
    assert.match(prompt, /Hotel Chair Supplier Guide/)
    assert.doesNotMatch(prompt, /Dining Table Size/)
    return [{ n: 1, relevance: 'high', intent: 'buy', follow: 'new', reason: 'Matches our hotel contract buyers' }]
  }
  const ctx = context({
    competitor_pages: [
      page('bulk', { burst: true, title: 'Anything' }),
      page('tag', { kind: 'other', title: 'Tag page' }),
      page('covered', { title: 'Dining Table Size Guide' }),
      page('hotel', { title: 'Hotel Chair Supplier Guide' }),
    ],
    articles: [{ id: 'a', title: 'Dining table size guide for 10 people' }],
    search_pages: [{ id: 's', top_queries: JSON.stringify([{ query: 'hotel chair supplier', impressions: 40 }]) }],
  })
  const r = await comp.judge({}, ctx)
  assert.equal(asked, 1)
  assert.equal(r.judged, 4)
  const by = Object.fromEntries(ctx.tables.competitor_pages.map((p) => [p.id, p]))
  assert.equal(by.bulk.follow, 'none')
  assert.equal(by.tag.follow, 'none')
  assert.equal(by.covered.follow, 'none')
  assert.match(by.covered.covered_by, /Dining table/)
  assert.equal(by.hotel.relevance, 'high')
  assert.equal(by.hotel.demand, 40)
  // 7 天内不再判断
  ctx.tables.competitor_pages.push(page('later', { title: 'Restaurant Booth Guide' }))
  assert.equal((await comp.judge({}, ctx)).judged, 0)
  assert.equal(asked, 1)
})

test('a large same-day batch from one competitor counts as a bulk change even without the old flag', async () => {
  globalThis.cvAsk = async () => assert.fail('should not ask the model')
  const ctx = context({ competitor_pages: Array.from({ length: 31 }, (_, i) => page('p' + i, { kind: 'product', title: 'Side cabinet ' + i })) })
  await comp.judge({}, ctx)
  assert.ok(ctx.tables.competitor_pages.every((p) => p.follow === 'none'))
})

test('growth only takes judged high-value competitor pages', () => {
  const ctx = context({
    competitor_pages: [
      page('high', { title: 'Hotel Chair Supplier Guide', relevance: 'high', follow: 'new', value_reason: 'buyers', judged_at: today }),
      page('mid', { title: 'Sofa ideas', relevance: 'medium', follow: 'new', judged_at: today }),
      page('raw', { title: 'Not judged yet' }),
    ],
  })
  growth.scan({}, ctx)
  const titles = growth.list({}, ctx).items.map((i) => i.title)
  assert.deepEqual(titles, ['Hotel Chair Supplier Guide'])
})

test('"try another approach" only for traffic changes that were measured and did not improve', () => {
  const change = (id, kind, status, verdict) => ({ id, kind, status, verdict, channel_id: 'site', title: id, pages: '["https://site/a"]' })
  const ctx = context({ site_changes: [change('fix', 'issue_fix', 'reviewed', 'flat'), change('none', 'search_meta', 'no_data'), change('art', 'article', 'reviewed', 'worse'), change('meta', 'search_meta', 'reviewed', 'flat')] })
  growth.scan({}, ctx)
  assert.deepEqual(growth.list({}, ctx).items.filter((i) => i.kind === 'retry').map((i) => i.change_id), ['meta'])
})

test('landing from a competitor item without a site uses the project site (creght first)', () => {
  const ctx = context({
    channels: [{ id: 'wp', type: 'wordpress' }, { id: 'cg', type: 'creght_site' }, { id: 'x', type: 'x' }],
    growth_items: [{ id: 'g', key: 'content::accent chair', kind: 'new_content', channel_id: '', title: 'Accent Chair Manufacturer', status: 'pending', evidence: '[]', target_queries: '[]', question_ids: '[]' }],
  })
  const r = growth.toContent({ id: 'g', format: 'landing' }, ctx)
  assert.equal(r.task, 'landing-page')
  assert.equal(ctx.tables.landing_pages[0].channel_id, 'cg')
  assert.equal(ctx.tables.growth_items[0].channel_id, 'cg')
  const none = context({ channels: [], growth_items: [{ ...ctx.tables.growth_items[0], channel_id: '', landing_id: '' }] })
  assert.throws(() => growth.toContent({ id: 'g', format: 'landing' }, none), /publishable site/)
})

test('"pick 3 more" moves the top backlog items into this week', () => {
  const ctx = context({ growth_items: Array.from({ length: 5 }, (_, i) => ({ id: 'b' + i, key: 'b' + i, kind: 'low_ctr', status: 'pending', week: '', active_signal: true, estimated_clicks: 10 - i, evidence: '[]', target_queries: '[]', question_ids: '[]' })) })
  const r = growth.more({ n: 3 }, ctx)
  assert.equal(r.added, 3)
  assert.deepEqual(ctx.tables.growth_items.filter((i) => i.week === growth.weekOf()).map((i) => i.id).sort(), ['b0', 'b1', 'b2'])
})
