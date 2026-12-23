import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// AI 说错的纠正（geo_corrections）：geo.report / siteFixed / corrections / judge / share，以及增长计划里「纠正 AI 品牌介绍」的状态跟着纠正走
async function source(path, prefix = '') {
  const s = fs.readFileSync(new URL('../../core/features/' + path, import.meta.url), 'utf8').replace(/^import .*$/gm, '')
  return import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(prefix + '\n' + s)).toString('base64'))
}
const fix = await source('websites/local/_geo_fix.ts')
globalThis.geoFix = fix
const geo = await source('websites/local/geo.ts', `const L=(ctx,zh,en)=>en;const {backfillCorrections,engineKey,newestResult,nowISO}=globalThis.geoFix;`)
const gsc = await source('websites/local/_gsc.ts')
globalThis.geoCtr = gsc.expectedCtr
const growth = await source('plan/local/growth.ts', `const L=(ctx,zh,en)=>en;const expectedCtr=globalThis.geoCtr;const originsJson=(...l)=>JSON.stringify(l.flat());const createLanding=(x,ctx)=>ctx.db.insert('landing_pages',x);const {backfillCorrections}=globalThis.geoFix;const relinkGrowth=()=>0;`)

function context(seed = {}) {
  let n = 0
  const tables = structuredClone(seed)
  return {
    tables,
    chat_id: 'chat-1',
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
const answer = (id, engine, created_at, extra = {}) => ({ id, channel_id: 'site', question_id: 'q', question: 'Who is ACME?', kind: 'facts', engine, created_at, answer: 'ACME was founded in 1990', ...extra })

test('report creates one correction per question × engine and also marks the answer', () => {
  const ctx = context({ geo_results: [answer('r1', 'doubao', '2026-11-01')] })
  const { id } = geo.report({ result_id: 'r1', report: 'Founded in 2005, not 1990' }, ctx)
  assert.equal(ctx.tables.geo_results[0].user_report, 'Founded in 2005, not 1990')
  geo.report({ result_id: 'r1', report: 'Founded in 2005' }, ctx)
  assert.equal(ctx.tables.geo_corrections.length, 1)
  const c = ctx.tables.geo_corrections[0]
  assert.equal(c.id, id)
  assert.equal(c.engine, 'doubao')
  assert.equal(c.status, 'open')
  assert.equal(c.chat_id, 'chat-1')
})

test('after the site fix only a newer answer from the same AI is offered for judgement; the system never judges', () => {
  const ctx = context({ geo_results: [answer('r1', 'doubao', '2026-11-01'), answer('other', 'kimi', '2026-12-05')] })
  const { id } = geo.report({ result_id: 'r1', report: 'wrong year' }, ctx)
  geo.siteFixed({ id, note: 'About page states 2005' }, ctx)
  let c = geo.corrections({ channel_id: 'site' }, ctx).items[0]
  assert.equal(c.status, 'site_fixed')
  assert.equal(c.awaiting, false, 'a newer answer from another AI does not count')
  assert.throws(() => geo.judge({ id, verdict: 'corrected' }, ctx), /new answer/)
  ctx.tables.geo_results.push(answer('r2', 'doubao', '2099-01-01', { answer: 'ACME was founded in 2005' }))
  c = geo.corrections({ channel_id: 'site' }, ctx).items[0]
  assert.equal(c.awaiting, true)
  assert.equal(c.recheck.id, 'r2')
  assert.equal(c.status, 'site_fixed', 'still waiting for the user to decide')
  geo.judge({ id, verdict: 'corrected', result_id: 'r2' }, ctx)
  assert.equal(ctx.tables.geo_corrections[0].status, 'corrected')
  assert.equal(ctx.tables.geo_corrections[0].recheck_result_id, 'r2')
})

test('still wrong goes back to open work; reporting again keeps the recorded site fix', () => {
  const ctx = context({ geo_results: [answer('r1', 'doubao', '2026-11-01')] })
  const { id } = geo.report({ result_id: 'r1', report: 'wrong year' }, ctx)
  geo.siteFixed({ id, note: 'About page' }, ctx)
  ctx.tables.geo_results.push(answer('r2', 'doubao', '2099-01-01'))
  geo.judge({ id, verdict: 'still_wrong' }, ctx)
  assert.equal(ctx.tables.geo_corrections[0].status, 'still_wrong')
  geo.report({ result_id: 'r2', report: 'still says 1990' }, ctx)
  assert.equal(ctx.tables.geo_corrections.length, 1)
  assert.equal(ctx.tables.geo_corrections[0].status, 'open')
  assert.equal(ctx.tables.geo_corrections[0].site_fix_note, 'About page')
})

test('legacy user_report rows are backfilled once (latest per question × engine)', () => {
  const ctx = context({
    geo_results: [
      answer('old', 'doubao', '2026-10-01', { user_report: 'old note', reported_at: '2026-10-02' }),
      answer('new', 'doubao', '2026-11-01', { user_report: 'new note', reported_at: '2026-11-02' }),
      answer('k', 'kimi', '2026-11-01', { user_report: 'kimi note' }),
    ],
  })
  geo.corrections({ channel_id: 'site' }, ctx)
  geo.corrections({ channel_id: 'site' }, ctx)
  assert.equal(ctx.tables.geo_corrections.length, 2)
  assert.equal(ctx.tables.geo_corrections.find((c) => c.engine === 'doubao').report, 'new note')
})

test('share toggles client visibility with a confirmation time', () => {
  const ctx = context({ geo_results: [answer('r1', 'doubao', '2026-11-01')] })
  const { id } = geo.report({ result_id: 'r1', report: 'wrong' }, ctx)
  geo.share({ id, visible: true }, ctx)
  assert.equal(ctx.tables.geo_corrections[0].client_visible, true)
  assert.ok(ctx.tables.geo_corrections[0].client_confirmed_at)
  geo.share({ id, visible: false }, ctx)
  assert.equal(ctx.tables.geo_corrections[0].client_visible, false)
  assert.equal(ctx.tables.geo_corrections[0].client_confirmed_at, '')
})

test('growth item follows the corrections: open → pending, all site fixed → waiting, all corrected → done', () => {
  const ctx = context({ geo_results: [answer('d', 'doubao', '2026-11-01'), answer('k', 'kimi', '2026-11-01')] })
  const a = geo.report({ result_id: 'd', report: 'wrong year' }, ctx).id
  const b = geo.report({ result_id: 'k', report: 'wrong product count' }, ctx).id
  growth.scan({}, ctx)
  let items = ctx.tables.growth_items.filter((i) => i.kind === 'brand')
  assert.equal(items.length, 1, 'two AIs, one question → one item')
  assert.equal(items[0].status, 'pending')
  assert.equal(JSON.parse(items[0].evidence).length, 2)
  geo.siteFixed({ id: a }, ctx)
  growth.scan({}, ctx)
  assert.equal(ctx.tables.growth_items[0].status, 'pending', 'one AI still open')
  geo.siteFixed({ id: b }, ctx)
  growth.scan({}, ctx)
  assert.equal(ctx.tables.growth_items[0].status, 'waiting')
  ctx.tables.geo_results.push(answer('d2', 'doubao', '2099-01-01'), answer('k2', 'kimi', '2099-01-01'))
  geo.judge({ id: a, verdict: 'corrected' }, ctx)
  geo.judge({ id: b, verdict: 'still_wrong' }, ctx)
  growth.scan({}, ctx)
  assert.equal(ctx.tables.growth_items[0].status, 'pending', 'still wrong reopens the item')
  assert.match(ctx.tables.growth_items[0].retry_note, /still/)
  geo.report({ result_id: 'k2', report: 'still wrong' }, ctx)
  geo.siteFixed({ id: b }, ctx)
  ctx.tables.geo_results.push(answer('k3', 'kimi', '2099-02-01'))
  geo.judge({ id: b, verdict: 'corrected' }, ctx)
  growth.scan({}, ctx)
  items = ctx.tables.growth_items.filter((i) => i.kind === 'brand')
  assert.equal(items.length, 1)
  assert.equal(items[0].status, 'done')
})
