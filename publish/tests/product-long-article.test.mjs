import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'product-article-'))
after(() => rmSync(dir, { recursive: true, force: true }))
mkdirSync(join(dir, 'plugins'))
symlinkSync(resolve('../annulo-plugins-public/social'), join(dir, 'plugins/social'), 'dir')
symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir')
for (const name of ['publish', '_types', '_i18n']) cpSync(`core/local/${name}.ts`, join(dir, 'local', name + '.ts'))
cpSync('product/lib/edition.ts', join(dir, 'lib/edition.ts'))
const path = join(dir, 'article.mjs')
execFileSync('esbuild', ['--bundle', '--format=esm', '--platform=node', '--external:../components/wizard/*', '--external:react', '--external:lucide-react', '--loader=ts', '--outfile=' + path], {
  cwd: dir, stdio: 'pipe', input: `
    export { prepare } from './local/publish'
    export { platformsFor } from './local/_types'
    export { CHANNELS } from './lib/edition'
  `,
})
const { prepare, platformsFor, CHANNELS } = await import(pathToFileURL(path))
test('product enables Zhihu and Juejin for articles', () => {
  for (const type of ['zhihu', 'juejin']) {
    assert.ok(platformsFor('article', CHANNELS).includes(type))
    assert.ok(!platformsFor('post', CHANNELS).includes(type))
  }
})

const article = { id: 'source', type: 'article', title: '工具使用', body: '## 安装\n\n![图](https://example.org/p.png)', tags: '["工具"]', cover: 'https://example.org/c.png' }
function fixture() {
  const rows = new Map()
  const db = {
    get(table, id) {
      if (table === 'articles') return article
      if (table === 'social_accounts') return { id, type: id }
      if (table === 'social_posts') return rows.get(id)
    },
    query(table, { where }) { return { list: [...rows.values()].filter(row => row.channel_id === where.channel_id) } },
    insert(table, data) { const row = { ...data, id: 'post-' + data.channel_id }; rows.set(row.id, row); return row },
    delete(table, id) { rows.delete(id) },
  }
  return { rows, db }
}
for (const scheduled of [false, true]) test('one article prepares two posts with a shared cover ' + (scheduled ? 'for scheduling' : 'for immediate publishing'), () => {
  const ctx = fixture()
  const r = prepare({ article_id: article.id, channel_ids: ['zhihu','juejin'], juejin_category: '前端',
    ...(scheduled ? { scheduled_at: new Date(Date.now() + 3600000).toISOString() } : {}) }, ctx)
  assert.deepEqual(r.problems, [])
  assert.equal(r.ready.length, 2)
  for (const { post_id, channel_id } of r.ready) {
    const p = ctx.rows.get(post_id)
    assert.equal(p.kind, 'article')
    assert.equal(p.body, article.body)
    assert.equal(p.article_id, article.id)
    assert.equal(p.video_cover, article.cover)
    assert.equal(p.category, channel_id === 'juejin' ? '前端' : '')
    assert.equal(p.status, scheduled ? 'scheduled' : 'approved')
  }
})
test('missing category is reported for Juejin only', () => {
  const ctx = fixture()
  const r = prepare({ article_id: article.id, channel_ids: ['zhihu','juejin'] }, ctx)
  assert.deepEqual(r.ready.map(x => x.channel_id), ['zhihu'])
  assert.deepEqual(r.problems.map(x => x.channel_id), ['juejin'])
  assert.equal(ctx.rows.size, 1)
})
