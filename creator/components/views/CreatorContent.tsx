import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, AtSign, ClipboardCheck, Boxes, Check, CheckCircle2, Copy, FilePenLine, Wand2, Download, Loader, MoreHorizontal, RefreshCw, Pencil, Plus, Repeat2, Send, Trash2, X, Sparkles, ChevronDown, SlidersHorizontal } from 'lucide-react'
import InspirationLibrary, { InspirationReferences } from '../InspirationLibrary'
import { WritingBriefPage } from '../ContentEvidence'
import { NotionLogo } from '../BrandIcons'
import { ArticleEditor, ArticleView, draftOf, patchOf, sameDraft, type ArticleDraft } from '../ArticleEditor'
import { CreatorStatus, ManualPublishDialog, ManualRecords } from '../ManualPublish'
import { parseManualPosts, platformOf } from '../../lib/manualPosts'
import { articleStatus, type ContentStatus } from '../../lib/articleStatus'
import { TYPE_META, TypeBadge, typeOf, type ArticleType } from '../ArticleTypes'
import { PublishDialog, PublishRecords } from '../ArticlePublish'
import RewriteDialog, { REWRITE_TASK } from '../RewriteDialog'
import type { DraftControl } from '../Draft'
import Folder, { RenameInput } from '../Folder'
import FolderPublish from '../FolderPublish'
import type { PresetMode } from '../../lib/presets'
import { Badge, Button, Dialog, Field, Notice, PageHeader, Segmented, Skeleton, cx, fmtTime, inputCls, toast, type Tone } from '../ui'
import { TaskFailed, TaskRequirements, TaskRunning, useTask } from '../Task'
import { CHANNEL_TYPES } from '../../lib/channels'
import { useTables } from '../../lib/useTables'
import { copyRefs, refOf } from '../../lib/refs'
import { clearUnsaved, readUnsaved, writeUnsaved } from '../../lib/unsaved'
import { dbCreate, dbDelete, dbList, dbPatch, openChat, openShuttleSettings, runLocal, runTask, type Article, type ArticleStatus, type Publication, type SocialPost, type Topic, type TopicStatus } from '../../lib/shuttle'
import type { Ctx } from './types'
import { isEn, numLocale, tr } from '../../lib/i18n'

// label 按当前语言取（getter）
const lbl = (key: string, tone: Tone) => ({ get label() { return tr(key) }, tone })
// 草稿 / 已发布：默认跟随发布记录，也可由用户手动标记。
const ARTICLE_STATUS: Partial<Record<ArticleStatus, { label: string; tone: Tone }>> = {
  draft: lbl('content.a_draft', 'default'),
  published: lbl('content.a_published', 'ok'),
}
const TOPIC_STATUS: Record<TopicStatus, { label: string; tone: Tone }> = {
  idea: lbl('content.t_idea', 'primary'),
  writing: lbl('content.t_writing', 'warn'),
  done: lbl('content.t_done', 'ok'),
  dropped: lbl('content.t_dropped', 'default'),
}

type Tab = 'articles' | 'topics' | 'inspiration' | 'marketing'

/** 任务 id（tasks/write-article.md）：「写一篇」「写成文章」交给助手按它写，过程看得见 */
const WRITE_TASK = 'write-article'
/** 任务 id（tasks/revise-article.md）：文章页「AI 修改」 */
const REVISE_TASK = 'revise-article'
/** 任务 id（tasks/suggest-topics.md）：「出一批选题」，GEO 页「写成选题」也是它 */
export const TOPICS_TASK = 'suggest-topics'
type Writer = ReturnType<typeof useTask>

/**
 * 能「在这篇上做」的模板（creator）传进来（docs/artifacts.md）：task 是「在这篇上做」的任务（参数 { article_id, note }：
 * 照稿子写正文、配图、做视频…），Panel 是文章页正文下面的产物（artifacts）。传了才有稿子、「在这篇上做」和产物；没传就和以前一样只有改写。
 */
// file / setFile：文件夹里打开的文件或目录，记在地址栏（?file=），头部的返回先一级级退回文件夹，手机的返回手势也一样
export type AIWork = { task: string; Panel: ComponentType<{ article: Article; all: Article[]; open: (id: string) => void; onChanged: () => void; file?: string; setFile?: (p: string, replace?: boolean) => void }> }

/** 自媒体的内容中心（从 core 的内容中心分出来，docs/content-model.md）：每条内容一个文件夹，稿子、脚本、文案、视频都是里面的文件 */
const FOLDER_WORK: AIWork = { task: 'work-on-content', Panel: ({ article, onChanged, file, setFile }) => <Folder article={article} onChanged={onChanged} sel={file} setSel={setFile} /> }

/** 交给「在这篇上做」的任务：开一段对话、在右侧打开 */
async function startWork(work: AIWork, articleId: string, note: string) {
  const r = await runTask(work.task, { article_id: articleId, note })
  openChat(r.chat_id)
}
/**
 * 另写一篇（内容没有类型，docs/content-model.md）：新建一条内容，记下照哪条写的（source_id），
 * 稿子里写「照哪条另写」和这次的要求，交给「在这条上做」；做成图文、视频还是长文由要求定。返回新内容的 id
 */
async function forkContent(work: AIWork, src: Article, note: string) {
  const t = new Date().toISOString()
  const row = await dbCreate('articles', { title: tr('content.fork_title', { title: src.title || tr('content.untitled') }).slice(0, 200), summary: '', tags: '[]', status: 'draft', source_id: src.id, created_at: t, updated_at: t })
  const call = (fn: string, input: Record<string, unknown> = {}) => runLocal(`folder.${fn}`, { article_id: row.id, ...input })
  await call('create')
  await call('write', { path: isEn() ? 'brief.md' : '稿子.md', text: [tr('content.fork_brief', { title: src.title }), note].filter(Boolean).join('\n\n') + '\n' })
  await startWork(work, row.id, tr('content.fork_ai_note', { source: src.id }))
  return row.id as string
}
type WriteInput = { topic_id?: string; subject?: string; channel_id?: string }

/** 选题的写作简报（JSON）写成稿子里的几行 */
function briefText(raw?: string) {
  let b: Record<string, unknown> = {}
  try { b = JSON.parse(raw || '{}') } catch { return raw ?? '' }
  return Object.entries(b).filter(([, v]) => v && (!Array.isArray(v) || v.length)).map(([k, v]) => `- ${k}：${Array.isArray(v) ? v.join('、') : typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n')
}

/**
 * 删掉一篇文章：已经发出去、正在发、排了期的不能删（先在发布记录里处理）；没发出去的发布记录（社媒的、网站的）一起删掉，
 * 免得留下指向不存在的文章的记录。删完顶部提示一下
 */
export async function removeArticle(a: Article, posts: SocialPost[], pubs: Publication[]) {
  const mine = posts.filter((p) => p.article_id === a.id)
  const sites = pubs.filter((p) => p.article_id === a.id)
  if (mine.some((p) => ['published', 'publishing', 'scheduled'].includes(p.status)) || sites.some((p) => p.status === 'published' || p.status === 'publishing' || !!p.scheduled_at)) throw new Error(tr('article.delete_published'))
  for (const p of mine) await dbDelete('social_posts', p.id)
  for (const p of sites) await dbDelete('publications', p.id)
  await dbDelete('articles', a.id)
  toast(tr('article.deleted', { title: a.title || tr('versions.untitled') }))
}

/** 内容：文章（一篇一种类型，直接发到支持它的账号）和选题池 */
export default function Content({ ctx, params, setParam, inspiration = false, planning, work = FOLDER_WORK }: { ctx: Ctx; params: Record<string, string>; setParam: (k: string, v: string, replace?: boolean) => void; inspiration?: boolean; planning?: ReactNode; work?: AIWork }) {
  const tab: Tab = planning && params.tab === 'marketing' ? 'marketing' : inspiration && params.tab === 'inspiration' ? 'inspiration' : params.tab === 'topics' ? 'topics' : 'articles'
  const [articles, setArticles] = useState<Article[] | null>(null)
  const [topics, setTopics] = useState<Topic[] | null>(null)
  const [posts, setPosts] = useState<SocialPost[]>([])
  // 网站的发布记录（publications）：一篇文章在一个网站上一行
  const [pubs, setPubs] = useState<Publication[]>([])
  const [error, setError] = useState('')
  const [writingInput, setWritingInput] = useState<WriteInput | null>(null)
  const [writingNotes, setWritingNotes] = useState('')
  const [savingSelf, setSavingSelf] = useState(false)
  // 「写作要求」在页头的「更多」里
  const [reqOpen, setReqOpen] = useState(false)

  // 每篇文章有几个产物（artifacts：资料库里带 article_id 的，AI 给这篇做的视频、图片、网页…）。没有这个字段的模板都是 0，不显示
  const [artifacts, setArtifacts] = useState<Record<string, number>>({})
  const load = useCallback(() => {
    return Promise.all([dbList('articles'), dbList('topics'), dbList('social_posts').catch(() => []), dbList('publications').catch(() => []), dbList('assets').catch(() => [])])
      .then(([a, t, p, pb, as]) => {
        setPosts(p.filter((x) => !!x.article_id))
        setPubs(pb)
        const n: Record<string, number> = {}
        for (const x of as as { article_id?: string }[]) if (x.article_id) n[x.article_id] = (n[x.article_id] ?? 0) + 1
        setArtifacts(n)
        setArticles(a)
        setTopics(t)
      })
      .catch((e) => setError(e.message))
  }, [])
  useEffect(() => {
    setArticles(null)
    setTopics(null)
    load()
  }, [load])
  // 用到的表变了（助手、本机函数、后台发布、别的页面写的，或者这里自己改的）：静默重拉，不清空
  useTables(['articles', 'topics', 'social_posts', 'publications', 'assets'], load, ctx.rev)
  // 每篇发到了哪些网站和账号（只算发出去的）：列表里显示成标签，也决定「已发布」
  const publishedTo = useMemo(() => {
    const to: Record<string, { id: string; channel_id: string }[]> = {}
    for (const p of pubs) if (p.status === 'published') (to[p.article_id] ??= []).push({ id: p.channel_id, channel_id: p.channel_id })
    for (const p of posts) if (p.status === 'published') (to[p.article_id!] ??= []).push(p)
    return to
  }, [posts, pubs])
  // 手动登记过平台的（小红书、抖音这些自己发的，ManualPublish.tsx）也算发出去了
  const statusOf = (a: Article): ContentStatus => articleStatus(a, !!publishedTo[a.id]?.length || parseManualPosts(a.manual_posts).length > 0)

  const writer = useTask(WRITE_TASK, load)
  // 新建内容「让 AI 写」、选题「写成文章」走的是「在这条上做」（work-on-content），列表上的进行中提示和按钮能不能点看它
  const worker = useTask(FOLDER_WORK.task, load)
  const openWriter = (input: WriteInput = {}) => {
    setWritingNotes('')
    setWritingInput(input)
  }
  // 新建一条内容（内容不分类型，docs/content-model.md）：建好文件夹，弹窗里写的存成 稿子.md（第一行当名字）；
  // 从选题来的，选题的标题和简报也写进稿子，选题标成已做
  const createContent = async () => {
    const notes = writingNotes.trim()
    const topic = writingInput?.topic_id ? topics?.find((x) => x.id === writingInput.topic_id) : undefined
    const title = (topic?.title || notes.split('\n')[0].replace(/^#+\s*/, '').trim() || writingInput?.subject || tr('content.untitled')).slice(0, 200)
    const t = new Date().toISOString()
    const row = await dbCreate('articles', { title, summary: '', tags: '[]', status: 'draft', ...(topic ? { topic_id: topic.id } : {}), created_at: t, updated_at: t })
    const call = (fn: string, input: Record<string, unknown> = {}) => runLocal(`folder.${fn}`, { article_id: row.id, ...input })
    await call('create')
    const brief = topic ? [`# ${topic.title}`, topic.angle, briefText(topic.brief), notes].filter(Boolean).join('\n\n') : notes
    if (brief) await call('write', { path: isEn() ? 'brief.md' : '稿子.md', text: brief + '\n' })
    if (topic) await dbPatch('topics', topic.id, { status: 'done', article_id: row.id })
    return row.id as string
  }
  const openNew = (id: string) => { setWritingInput(null); load(); setParam('tab', 'articles'); setParam('article', id) }
  // 让 AI 做：建好内容，交给「在这条上做」，照稿子做（没写也没选题就从选题池挑一个），做出来的放进文件夹
  const startWriting = async () => {
    if (!writingInput) return
    setSavingSelf(true)
    try {
      const empty = !writingNotes.trim() && !writingInput.topic_id
      const id = await createContent()
      openNew(id)
      if (work) await startWork(work, id, tr(empty ? 'content.new_ai_pick' : 'content.new_ai_note'))
    } catch (e) { toast((e as Error).message, 'error') } finally { setSavingSelf(false) }
  }
  // 自己写：建好内容打开它，在文件夹里写
  const writeSelf = async () => {
    setSavingSelf(true)
    try { openNew(await createContent()) } catch (e) { toast((e as Error).message, 'error') } finally { setSavingSelf(false) }
  }
  // 列表上的「更多 → 改写 / 复制」：改写弹窗和文章页的同一个；复制另存一篇草稿，打开它
  const [rewriting, setRewriting] = useState<Article | null>(null)
  const listRewriter = useTask(REWRITE_TASK, load)
  const copyArticle = async (a: Article) => {
    const r = await runLocal<{ article_id: string }>('convert.copy', { article_id: a.id })
    load()
    setParam('article', r.article_id)
  }
  // 只粘了一个 Notion 链接：导入那篇文档（docs 插件读，docsync 存成草稿）
  const docUrl = !writingInput?.topic_id && isDocUrl(writingNotes) ? writingNotes.trim() : ''
  const [importing, setImporting] = useState(false)
  // 导入失败：Notion 没连上（或要重新授权）时旁边给「去连接」
  const [importError, setImportError] = useState<{ message: string; connect: boolean } | null>(null)
  useEffect(() => setImportError(null), [writingNotes, writingInput])
  const importDoc = async () => {
    setImporting(true); setImportError(null)
    try {
      const r = await runLocal<{ article_id: string; warnings: string[] }>('docsync.create', { url: docUrl, type: 'article' })
      setWritingInput(null)
      load()
      setParam('tab', 'articles')
      setParam('article', r.article_id)
      for (const w of r.warnings ?? []) toast(w, 'error')
    } catch (e) {
      const src = await runLocal<{ provider: string; connected: boolean }[]>('docs/docs.sources', {}).catch(() => [])
      setImportError({ message: (e as Error).message, connect: !src.find((x) => x.provider === 'notion')?.connected })
    } finally { setImporting(false) }
  }
  // 社媒工作区的创建按钮也打开新建文章
  useEffect(() => {
    if (params.new !== '1') return
    openWriter()
    setParam('new', '')
  }, [params.new])
  // 出选题：选题页点「出一批选题」先弹窗写这次的要求
  const suggester = useTask(TOPICS_TASK, load)
  const topicTitle = (id?: string) => topics?.find((t) => t.id === id)?.title
  const openArticle = params.article ? articles?.find((a) => a.id === params.article) : undefined
  const writingTitle = topicTitle(writingInput?.topic_id) || writingInput?.subject

  if (openArticle) return <ArticleDetail key={openArticle.id} work={work} inspiration={inspiration} ctx={ctx} a={openArticle} all={articles ?? []} posts={posts.filter((p) => p.article_id === openArticle.id)} pubs={pubs.filter((p) => p.article_id === openArticle.id)} focus={params.version} displayStatus={statusOf(openArticle)} file={params.file ?? ''} setFile={(p, replace) => setParam('file', p, replace)} open={(id) => { setParam('version', ''); setParam('file', ''); setParam('article', id) }} onBack={() => { setParam('version', ''); setParam('file', ''); setParam('article', '') }} onChanged={load} />

  return (
    <div className="space-y-6">
      <PageHeader
        title={tr('content.title')}
        desc={tr('content.desc')}
        actions={
          <>
            {tab !== 'inspiration' && tab !== 'marketing' && <Button size="sm" onClick={() => openWriter()}><Plus />{tr('content.new_article')}</Button>}
            <HeaderMore items={[{ label: tr('content.req_btn'), icon: SlidersHorizontal, onClick: () => setReqOpen(true), hidden: !writer.task }]} />
          </>
        }
      />
      <div className="overflow-x-auto border-b border-border pb-3">
        <Segmented<Tab>
          value={tab}
          onChange={(v) => setParam('tab', v)}
          options={[
            { value: 'articles', label: `${tr('content.tab_articles')}${articles ? ` ${articles.length}` : ''}` },
            { value: 'topics', label: `${tr('content.tab_topics')}${topics ? ` ${topics.filter((t) => t.status === 'idea').length}` : ''}` },
            ...(inspiration ? [{ value: 'inspiration' as const, label: tr('inspiration.title') }] : []),
            ...(planning ? [{ value: 'marketing' as const, label: tr('marketing.plan_tab') }] : []),
          ]}
        />
      </div>
      {(error || writer.error) && <Notice tone="error">{error || writer.error}</Notice>}
      <TaskRunning
        runs={writer.task?.running ?? []}
        title={(r) => (topicTitle(r.input?.topic_id) ? tr('content.writing_topic', { title: topicTitle(r.input?.topic_id)! }) : r.input?.subject ? tr('content.writing_topic', { title: r.input.subject }) : tr('content.writing_pick'))}
        desc={tr('content.writing_desc')}
      />
      {!params.article && <TaskRunning
        runs={worker.task?.running ?? []}
        title={(r) => tr('content.working_on', { title: articles?.find((x) => x.id === r.input?.article_id)?.title || tr('content.untitled') })}
        desc={(r) => (typeof r.input?.note === 'string' && r.input.note.trim()) || ''}
      />}
      <TaskFailed task={writer.task} />
      {tab === 'marketing' ? planning : tab === 'inspiration' ? <InspirationLibrary ctx={ctx} params={params} setParam={setParam} onChanged={load} /> : tab === 'articles' ? (
        <Articles artifacts={artifacts} onChanged={load} onRewrite={setRewriting} onCopy={copyArticle} ctx={ctx} publishedTo={publishedTo} openVersion={(id, version) => { setParam('version', version); setParam('article', id) }} list={articles?.map((a) => ({ ...a, status: statusOf(a) })) ?? null} status={params.status ?? ''} setStatus={(s) => setParam('status', s)} type={params.type ?? ''} setType={(t) => setParam('type', t)} open={(id) => setParam('article', id)} onWrite={() => openWriter()} onDelete={async (a) => { try { await removeArticle(a, posts, pubs); load() } catch (e) { toast((e as Error).message, 'error') } }} />
      ) : (
        <Topics inspiration={inspiration} initialTopic={params.topic} onTopicClose={() => setParam('topic', '')} ctx={ctx} list={topics} onChanged={load} writer={writer} suggester={suggester} onWrite={openWriter} />
      )}
      <TaskRequirements task={writer.task} onSaved={writer.setTask} title={tr('content.req_title')} hint={tr('content.req_hint')} open={reqOpen} onOpenChange={setReqOpen} />
      {rewriting && <RewriteDialog open article={rewriting} starting={listRewriter.starting} error={listRewriter.error} onClose={() => setRewriting(null)}
        onWork={work ? async (note) => { await startWork(work, rewriting.id, note); setRewriting(null) } : undefined}
        onFork={work ? async (note) => { const id = await forkContent(work, rewriting, note); setRewriting(null); openNew(id) } : undefined}
        onStart={async (to, note) => { if (await listRewriter.run({ article_id: rewriting.id, type: to, note })) setRewriting(null) }}
        onConvert={async (to) => { const r = await runLocal<{ article_id: string }>('convert.toType', { article_id: rewriting.id, type: to }); setRewriting(null); load(); setParam('article', r.article_id) }} />}
      <Dialog open={writingInput !== null} onClose={() => setWritingInput(null)} title={writingTitle ? `${tr('content.new_article')} · ${writingTitle}` : tr('content.new_article')} width={700} footer={<><Button variant="ghost" onClick={() => setWritingInput(null)}>{tr('common.cancel')}</Button>{!docUrl && <Button variant="outline" onClick={writeSelf} disabled={savingSelf || writer.starting}>{savingSelf ? <Loader className="animate-spin" /> : <Pencil />}{tr('content.write_self')}</Button>}<Button variant={docUrl ? 'outline' : 'default'} onClick={startWriting} needsShuttle disabled={savingSelf || importing}>{savingSelf ? <Loader className="animate-spin" /> : <Sparkles />}{tr('content.ai_write_this')}</Button>{docUrl && <Button onClick={importDoc} disabled={importing}>{importing ? <Loader className="animate-spin" /> : <Download />}{tr('content.import_doc')}</Button>}</>}>
        <div className="space-y-4">
          {/* 这里写这篇写什么（主题、要点、草稿）；怎么写照「写作要求」，每篇都用 */}
          <Field label={tr('content.write_notes')}><textarea autoFocus value={writingNotes} placeholder={tr(writingInput?.topic_id ? 'content.write_notes_ph_topic' : 'content.write_notes_ph')} onChange={(e) => setWritingNotes(e.target.value)} rows={8} className={cx(inputCls, 'py-2 leading-relaxed')} /></Field>
          {!writingInput?.topic_id && <p className="-mt-2 flex items-center gap-1.5 text-sm text-muted-foreground"><NotionLogo size={16} className="shrink-0" />{tr(docUrl ? 'content.import_doc_hint' : 'content.import_doc_tip')}</p>}
          <p className="text-xs text-muted-foreground">{tr('content.write_notes_hint')}{writer.task && <button type="button" onClick={() => setReqOpen(true)} className="ml-1 cursor-pointer text-primary-text hover:underline">{tr('content.req_btn')}</button>}</p>
          {importError && <Notice tone="error"><div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1">{importError.message}</span>{importError.connect && <Button size="sm" variant="outline" onClick={() => openShuttleSettings('mcp')}>{tr('content.open_mcp')}</Button>}</div></Notice>}
          {writer.error && <Notice tone="error">{writer.error}</Notice>}
        </div>
      </Dialog>
    </div>
  )
}

/**
 * 从文档导入的文章：显示来源和同步时间，「从文档更新」把文档现在的内容拉回来（core/local/docsync.ts）。
 * 打开时查一次文档的最后编辑时间，比上次同步新就标「文档有更新」；这边改过正文的，覆盖前先问。
 */
function DocSource({ a, onChanged }: { a: Article; onChanged: () => void }) {
  const src = useMemo(() => { try { return JSON.parse(a.source_doc || 'null') as { provider: string; url: string; title?: string; synced_at?: string } | null } catch { return null } }, [a.source_doc])
  const [updated, setUpdated] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    setUpdated(false)
    if (!src?.url) return
    runLocal<{ updated: boolean }>('docsync.status', { article_id: a.id }).then((r) => setUpdated(!!r.updated)).catch(() => {})
  }, [a.id, src?.synced_at])
  if (!src?.url) return null
  const pull = async (force: boolean) => {
    setBusy(true)
    try {
      const r = await runLocal<{ conflict: boolean; warnings?: string[] }>('docsync.pull', { article_id: a.id, force })
      if (r.conflict) return setConfirm(true)
      setConfirm(false)
      setUpdated(false)
      for (const w of r.warnings ?? []) toast(w, 'error')
      toast(tr('content.doc_pulled'))
      onChanged()
    } catch (e) { toast((e as Error).message, 'error') } finally { setBusy(false) }
  }
  return <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
    <span className="min-w-0 truncate">{tr('content.doc_source')}<a href={src.url} target="_blank" rel="noreferrer" className="text-primary-text hover:underline">Notion{src.title ? ` · ${src.title}` : ''}</a></span>
    {src.synced_at && <span>{tr('content.doc_synced', { time: fmtTime(src.synced_at) })}</span>}
    {updated && <Badge tone="warn">{tr('content.doc_updated')}</Badge>}
    <button type="button" disabled={busy} onClick={() => pull(false)} className="inline-flex cursor-pointer items-center gap-1 text-primary-text hover:underline disabled:cursor-default disabled:opacity-50">{busy ? <Loader className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}{tr('content.doc_pull')}</button>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title={tr('content.doc_pull')} footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>{tr('common.cancel')}</Button><Button onClick={() => pull(true)} disabled={busy}>{busy && <Loader className="animate-spin" />}{tr('content.doc_overwrite')}</Button></>}>
      <p className="text-sm">{tr('content.doc_conflict')}</p>
    </Dialog>
  </div>
}

/** 粘的是不是一篇外部文档（现在只有 Notion）的链接：整段只有这一个链接 */
const isDocUrl = (s: string) => /^https?:\/\/(?:[\w-]+\.)*notion\.(?:so|site|com)\/\S+$/i.test(s.trim())


/** 页头的「更多」：不常用的设置（写作要求…）收在这里，点外面、按 Esc 收起 */
function HeaderMore({ items }: { items: { label: string; icon: typeof SlidersHorizontal; onClick: () => void; hidden?: boolean }[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const shown = items.filter((i) => !i.hidden)
  if (!shown.length) return null
  return <div ref={ref} className="relative">
    <Button variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{tr('content.more_actions')}<ChevronDown className="size-3.5" /></Button>
    {open && <div role="menu" className="absolute top-full right-0 z-40 mt-2 w-48 rounded-xl border border-border bg-popover p-1.5 text-sm text-popover-foreground shadow-xl">
      {shown.map((i) => <button key={i.label} type="button" role="menuitem" onClick={() => { setOpen(false); i.onClick() }} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent"><i.icon className="size-4" />{i.label}</button>)}
    </div>}
  </div>
}

function Articles({ ctx, publishedTo, openVersion, list, status, setStatus, type, setType, open, onWrite, onDelete, onRewrite, onCopy, onChanged, artifacts = {} }: { artifacts?: Record<string, number>; onChanged: () => void | Promise<void>; onDelete: (a: Article) => Promise<void>; onRewrite: (a: Article) => void; onCopy: (a: Article) => Promise<void>; ctx: Ctx; publishedTo: Record<string, { id: string; channel_id: string }[]>; openVersion: (id: string, version: string) => void; list: Article[] | null; status: string; setStatus: (s: string) => void; type: string; setType: (t: string) => void; open: (id: string) => void; onWrite: () => void }) {
  const [query, setQuery] = useState('')
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const a of list ?? []) { c[a.status] = (c[a.status] ?? 0) + 1; c['t:' + typeOf(a)] = (c['t:' + typeOf(a)] ?? 0) + 1 }
    return c
  }, [list])
  const needle = query.trim().toLocaleLowerCase()
  const shown = (list ?? []).filter((a) => (!status || a.status === status) && (!type || typeOf(a) === type) && (!needle || `${a.title} ${a.summary || ''} ${typeOf(a) === 'article' ? '' : a.body || ''}`.toLocaleLowerCase().includes(needle)))
  const chip = (on: boolean) => cx('inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors', on ? 'border-primary/40 bg-primary/10 text-primary-text' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground')

  if (!list) return <Skeleton className="h-40 rounded-xl" />
  if (list.length === 0)
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/40 px-4 py-10 text-center">
        <p className="text-sm text-muted-foreground">{tr('content.no_articles')}</p>
        <div className="mt-4 flex items-center justify-center gap-2">
          <Button size="sm" onClick={onWrite}>
            <Plus /> {tr('content.new_article')}
          </Button>
        </div>
      </div>
    )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input type="search" aria-label={tr('content.search')} placeholder={tr('content.search')} value={query} onChange={(e) => setQuery(e.target.value)} className={cx(inputCls, 'min-w-40 flex-1')} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {[['', tr('common.all'), list.length] as const, ...(Object.keys(ARTICLE_STATUS) as ArticleStatus[]).map((k) => [k, ARTICLE_STATUS[k]!.label, counts[k] ?? 0] as const)].map(([k, label, n]) =>
          k && !n ? null : <button key={k || 'all'} onClick={() => setStatus(k)} className={chip(status === k)}>{label}<span className="tabular-nums opacity-70">{n}</span></button>,
        )}
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-background">
        {shown.map((a) => {
          // 发到了哪些账号：点标签打开这篇、定位到那条发布记录。宽屏和状态标签一列、右边对齐；手机上放到标题下面换行，不挤标题
          const manual = parseManualPosts(a.manual_posts)
          const chips = !!(publishedTo[a.id]?.length || manual.length) && [...(publishedTo[a.id] ?? []).map((v) => {
            const ch = ctx.channels.find((c) => c.id === v.channel_id)
            const Icon = ch ? CHANNEL_TYPES[ch.type]?.icon : undefined
            const label = ch ? ch.name : tr('content.removed_channel')
            const full = ch ? `${CHANNEL_TYPES[ch.type]?.label ?? ''} · ${ch.name}` : label
            return <button key={v.id} type="button" onClick={(e) => { e.stopPropagation(); openVersion(a.id, v.id) }} title={tr('content.open_version', { name: full })} className="inline-flex h-5 max-w-56 cursor-pointer items-center gap-1 rounded border border-border bg-muted/40 px-1.5 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-primary-text">{Icon && <Icon size={11} />}<span className="truncate">{label}</span></button>
          }), ...manual.map((m) => {
            // 手动登记的平台：没有账号，只显示平台名
            const { label, icon: Icon } = platformOf(m)
            return <button key={'m' + m.id} type="button" onClick={(e) => { e.stopPropagation(); openVersion(a.id, `manual-${m.id}`) }} title={tr('manual_pub.chip_title', { name: label })} className="inline-flex h-5 max-w-56 cursor-pointer items-center gap-1 rounded border border-dashed border-border bg-muted/40 px-1.5 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-primary-text"><Icon size={11} /><span className="truncate">{label}</span></button>
          })]
          // 内容没有类型（发的时候才挑发成图文、视频还是长文）；正文是上次发的那份文案，不显示
          const sub = a.summary
          return (
          <div key={a.id} role="button" tabIndex={0} onClick={() => open(a.id)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(a.id) } }} className={cx('group flex w-full cursor-pointer items-start gap-4 border-b border-border px-4 py-4 text-left last:border-b-0 hover:bg-accent/50', a.unread && 'bg-primary/5 shadow-[inset_3px_0_0_var(--color-primary)]', 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring')}>
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-sm font-medium leading-relaxed [overflow-wrap:anywhere] group-hover:text-primary-text">{a.unread && <span className="mr-1.5 inline-flex h-5 items-center rounded bg-primary px-1.5 align-[1px] text-[11px] font-semibold text-primary-foreground">{tr('article.new_badge')}</span>}{a.title || tr('versions.untitled')}</div>
              {sub && <div className="mt-1 line-clamp-1 text-xs leading-relaxed text-muted-foreground">{sub}</div>}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                <span className="whitespace-nowrap">{tr('content.updated')} {fmtTime(a.updated_at || a.created_at)}</span>
              </div>
              {chips && <div className="mt-2 flex flex-wrap items-center gap-1.5 md:hidden">{chips}</div>}
            </div>
            <div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
              <span className="flex items-center gap-1">
                <RowMore items={[{ label: tr('files.copy_ref'), icon: <AtSign className="size-4" />, onSelect: () => void copyRefs([refOf('articles', a.id)]) }]} onRewrite={() => onRewrite(a)} onCopy={() => onCopy(a)} onDelete={() => onDelete(a)} />
                <CreatorStatus article={a} status={a.status as ContentStatus} onChanged={onChanged} />
              </span>
              {chips && <span className="hidden max-w-md flex-wrap items-center justify-end gap-1.5 md:flex">{chips}</span>}
            </div>
          </div>
          )
        })}
        {shown.length === 0 && <div className="px-4 py-8 text-center text-sm text-muted-foreground">{query.trim() ? tr('content.no_search_results') : tr('content.none_in_status')}</div>}
      </div>
    </div>
  )
}

/** 列表每行的删除：悬停时出现，点一下变成「确认删除」，再点才删；点到别处就取消。删不了的（发出去了）顶部提示原因 */
/** 列表一行右上角的「更多」：改写、复制、删除（删除点两下确认）。点菜单不会打开这篇。
 * items 是排在改写前面的其他入口（产品运营的计划信息、编辑选题）；没有成品的行不传 onRewrite / onCopy / onDelete */
export function RowMore({ items = [], onRewrite, onCopy, onDelete }: { items?: { label: string; icon: ReactNode; onSelect: () => void }[]; onRewrite?: () => void; onCopy?: () => Promise<void>; onDelete?: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const positioned = pos !== null
  // 挂到 body，避开列表的圆角裁切；按窗口空间向上或向下展开。
  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const b = anchor.current?.getBoundingClientRect(), popup = menu.current
    if (!b || !popup) return
    const gap = 8, width = popup.offsetWidth
    const height = Math.min(popup.offsetHeight, window.innerHeight - gap * 2)
    const left = Math.max(gap, Math.min(b.right - width, window.innerWidth - width - gap))
    const below = window.innerHeight - b.bottom - gap
    const top = below >= height ? b.bottom + gap : Math.max(gap, b.top - height - gap)
    setPos({ left, top, maxHeight: window.innerHeight - gap * 2 })
  }, [open, confirm])
  useEffect(() => {
    if (open && positioned) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
  }, [open, positioned])
  useEffect(() => {
    if (!open) return
    const dismiss = () => { setOpen(false); setConfirm(false) }
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) dismiss() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { dismiss(); anchor.current?.focus({ preventScroll: true }) } }
    const scroll = (e: Event) => { if (!menu.current?.contains(e.target as Node)) dismiss() }
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true); window.addEventListener('resize', dismiss)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', dismiss) }
  }, [open])
  const act = async (key: string, fn: () => Promise<void> | void) => {
    setBusy(key)
    try { await fn(); setOpen(false); setConfirm(false) } catch (e) { toast((e as Error).message, 'error') } finally { setBusy('') }
  }
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent disabled:cursor-default disabled:opacity-60'
  return <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { setOpen(false); setConfirm(false); anchor.current?.focus({ preventScroll: true }) }
  }}>
    <button ref={anchor} type="button" aria-label={tr('content.more_actions')} title={tr('content.more_actions')} aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen((v) => !v); setConfirm(false) }}
      className={cx('inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground', open && 'bg-accent text-foreground')}><MoreHorizontal className="size-4" /></button>
    {open && createPortal(<div ref={menu} role="menu" aria-label={tr('content.more_actions')} style={pos ?? { visibility: 'hidden' }} className="fixed z-50 w-40 max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-sm text-popover-foreground shadow-xl">
      {items.map((it) => <button key={it.label} type="button" role="menuitem" className={item} onClick={() => act('item', it.onSelect)}>{it.icon}{it.label}</button>)}
      {!!items.length && (onRewrite || onCopy || onDelete) && <div role="separator" className="my-1 border-t border-border" />}
      {onRewrite && <button type="button" role="menuitem" className={item} onClick={() => act('rewrite', onRewrite)}><Repeat2 className="size-4" />{tr('content.row_rewrite')}</button>}
      {onCopy && <button type="button" role="menuitem" className={item} disabled={!!busy} onClick={() => act('copy', onCopy)}>{busy === 'copy' ? <Loader className="size-4 animate-spin" /> : <Copy className="size-4" />}{tr('content.row_copy')}</button>}
      {onDelete && (confirm
        ? <button type="button" role="menuitem" autoFocus disabled={!!busy} onClick={() => act('del', onDelete)} className={cx(item, 'bg-destructive font-medium text-white hover:bg-destructive/90 focus-visible:bg-destructive/90')}>{busy === 'del' ? <Loader className="size-4 animate-spin" /> : <Trash2 className="size-4" />}{tr('article.delete_confirm')}</button>
        : <button type="button" role="menuitem" onClick={() => setConfirm(true)} className={cx(item, 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10')}><Trash2 className="size-4" />{tr('content.del')}</button>)}
    </div>, document.body)}
  </div>
}

export function ArticleDetail({ ctx, a, all, posts, pubs, focus, displayStatus, open, onBack, onChanged, inspiration = false, publishScope, statusControl, publicationLinks, work, file = '', setFile: setFileRaw }: { file?: string; setFile?: (p: string, replace?: boolean) => void; work?: AIWork; inspiration?: boolean; publishScope?: 'website' | 'social'; statusControl?: ReactNode; publicationLinks?: ReactNode; ctx: Ctx; a: Article; all: Article[]; posts: SocialPost[]; pubs: Publication[]; focus?: string; displayStatus: ArticleStatus; open: (id: string) => void; onBack: () => void; onChanged: () => void }) {
  const type = typeOf(a)
  const [moreOpen, setMoreOpen] = useState(false)
  // 菜单往哪边展开：宽屏时按钮在一行最右边，往左；手机上按钮换到下一行的左边，往左会伸出屏幕，改往右。按打开时按钮的实际位置算
  const [moreLeft, setMoreLeft] = useState(false)
  const [requirementsOpen, setRequirementsOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!moreOpen) return
    moreRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const outside = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) { setMoreOpen(false); setConfirmDel(false) }
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMoreOpen(false); setConfirmDel(false); moreRef.current?.querySelector('button')?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [moreOpen])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<ArticleDraft>(() => draftOf(a))
  // base：开始编辑时（或上次同步时）表里的内容。表里的文章在别处变了（AI 改完、别的窗口保存）：
  // 没动过就直接换成新的；动过了提示用户选（stale）。editorKey 换了编辑器才会重新载入内容
  const [base, setBase] = useState(draft)
  const [stale, setStale] = useState(false)
  const [editorKey, setEditorKey] = useState(0)
  // 顶上这条（按钮）是吸顶的：编辑器的工具条吸在它下面，不能吸到 top-0 被它盖住。高度会随换行变，量出来交给 --sticky-top
  const [headerH, setHeaderH] = useState(0)
  const headerObserver = useRef<ResizeObserver | null>(null)
  const headerRef = useCallback((el: HTMLDivElement | null) => {
    headerObserver.current?.disconnect()
    if (!el) return
    const measure = () => requestAnimationFrame(() => setHeaderH(el.offsetHeight))
    measure()
    headerObserver.current = new ResizeObserver(measure)
    headerObserver.current.observe(el)
  }, [])
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [publishing, setPublishing] = useState(false)
  // 手动登记发布的弹窗（ManualPublish.tsx）：mark 是从状态「已发布」进来的（可以不选平台），add 是再登记一个平台
  const [recording, setRecording] = useState<'' | 'mark' | 'add'>('')
  const hasManual = parseManualPosts(a.manual_posts).length > 0
  // 交给 AI 的弹窗：打开时停在哪种做法、预先选哪条模板自带的预设（稿子的「AI 写成正文」是 from_draft）
  const [aiOpen, setAiOpen] = useState<{ mode?: PresetMode; preset?: string } | null>(null)
  const setRewritingOpen = (v: boolean) => setAiOpen(v ? { mode: 'new' } : null)
  // AI 修改：交给助手按任务 tasks/revise-article.md 改，它读的是表里现在的内容（包括手动改过的）
  const reviser = useTask(REVISE_TASK, onChanged)
  const revising = (reviser.task?.running ?? []).filter((r) => r.input?.article_id === a.id)
  // 改写：交给助手按任务 tasks/rewrite-article.md 另写一篇（原文不动），写好的出现在「改写出的文章」里
  const rewriter = useTask(REWRITE_TASK, onChanged)
  const rewriting = (rewriter.task?.running ?? []).filter((r) => r.input?.article_id === a.id)
  const source = a.source_id ? all.find((x) => x.id === a.source_id) : undefined
  const derived = all.filter((x) => x.source_id === a.id)
  // 刚改写完：上一次改写成功、是这篇的，挑那次之后存的改写出的文章，顶上给一个「打开」。点过「知道了」就不再提示（记在本机）
  const lastRewrite = !rewriting.length && rewriter.task?.last?.ok && rewriter.task.last.input?.article_id === a.id ? rewriter.task.last : null
  const doneKey = lastRewrite ? `creator.rewrite-seen:${a.id}:${lastRewrite.started_at}` : ''
  const [seen, setSeen] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('creator.rewrite-seen') || '[]') } catch { return [] } })
  const rewritten = lastRewrite && !seen.includes(doneKey) && Date.now() - Date.parse(lastRewrite.started_at) < 3 * 86400_000
    ? derived.filter((d) => (Date.parse(d.created_at || '') || 0) >= Date.parse(lastRewrite.started_at) - 60_000).sort((x, y) => (Date.parse(y.created_at || '') || 0) - (Date.parse(x.created_at || '') || 0))[0]
    : undefined
  const markSeen = () => { const next = [...seen, doneKey].slice(-50); setSeen(next); try { localStorage.setItem('creator.rewrite-seen', JSON.stringify(next)) } catch {} }
  // 改文章只写表，手机上（不在 Annulo 里）也能改；AI 修改、发布这些按钮自己会在 Annulo 外灰掉
  const locked = !!busy || revising.length > 0
  const fromRow = () => draftOf(a)
  const loadDraft = (d: ArticleDraft) => {
    setDraft(d)
    setBase(d)
    setStale(false)
    setEditorKey((k) => k + 1)
  }
  // 打开了就不再是新文章（左侧的数字跟着少一个）。只改这个字段，不动 updated_at
  useEffect(() => { if (a.unread) void dbPatch('articles', a.id, { unread: false }).then(onChanged).catch(() => {}) }, [a.id])
  // 空文章（刚新建的）直接进编辑
  useEffect(() => { if (!work && !a.body && !a.video && !draftOf(a).images.length && !(a as Article & { draft?: string }).draft) { loadDraft(fromRow()); setEditing(true) } }, [a.id])
  useEffect(() => {
    if (!editing) return
    const now = fromRow()
    if (sameDraft(now, base)) return
    if (sameDraft(draft, base) || sameDraft(draft, now)) loadDraft(now)
    else setStale(true)
  }, [a.updated_at, a.title, a.summary, a.body, a.video, a.images, a.tags, a.cover_text, a.category])

  // 手动标的状态（自动 / 草稿 / 已发布）：手机上在「更多」菜单里改，电脑上用头部的 ArticleStatus
  const manualStatus: 'auto' | ContentStatus = a.manual_status === 'draft' || a.manual_status === 'published' ? a.manual_status : 'auto'
  const setManualStatus = (v: 'auto' | ContentStatus) => run('status', async () => {
    await dbPatch('articles', a.id, { manual_status: v === 'auto' ? '' : v, updated_at: new Date().toISOString() })
    toast(tr('content_status.saved'))
  })
  // 文件夹里走过的路（打开文件、进目录）：返回退回上一步，也就是点进来的地方。网格是铺平的，子目录里的文件是从全部文件点进来的，
  // 不能退到它所在的目录。新的一步正好是上一步时（系统返回手势、这里的返回）出栈；没走过的（刷新进来）按目录往上退
  // 自动打开的文件（replace）不算走过的一步：从它返回直接退出这条内容，不退到什么都没选的文件夹
  const trail = useRef<string[]>([])
  const prevFile = useRef(file)
  const autoFile = useRef('')
  const replacing = useRef(false)
  const setFile = setFileRaw && ((p: string, replace?: boolean) => { replacing.current = !!replace; setFileRaw(p, replace) })
  useEffect(() => {
    const prev = prevFile.current
    prevFile.current = file
    if (prev === file) return
    if (replacing.current) { replacing.current = false; autoFile.current = file; return }
    const t = trail.current
    if (t[t.length - 1] === file) t.pop()
    else t.push(prev)
  }, [file])
  const back = () => {
    if (!file || !setFile || (file === autoFile.current && !trail.current.length)) return onBack()
    const t = trail.current
    setFile(t.length ? t[t.length - 1] : file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '')
  }
  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key)
    setError('')
    try {
      await f()
      onChanged()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setBusy('')
    }
  }

  const startEdit = () => {
    loadDraft(fromRow())
    setEditing(true)
  }
  const dirty = editing && !sameDraft(draft, fromRow())
  // 稿子的改动也由顶部的「保存」「取消」管（Draft 交上来的）
  const draftCtl = useRef<DraftControl | null>(null)
  const [draftDirty, setDraftDirty] = useState(false)
  const [draftRestoredAt, setDraftRestoredAt] = useState(0)
  const onDraftControl = useCallback((c: DraftControl) => { draftCtl.current = c; setDraftDirty(c.dirty); setDraftRestoredAt(c.restoredAt) }, [])
  const anyDirty = dirty || draftDirty
  // 没保存的修改存在这台电脑上（core/lib/unsaved.ts）：离开、刷新都不丢，下次打开这篇自动恢复。保存、取消（退出编辑）后删掉
  const unsavedKey = `article:${a.id}`
  const [restored, setRestored] = useState<{ at: number; changed: boolean } | null>(null)
  const wasEditing = useRef(false)
  useEffect(() => {
    const u = readUnsaved<ArticleDraft>(unsavedKey)
    if (!u || sameDraft(u.value, fromRow())) return clearUnsaved(unsavedKey)
    setBase(fromRow())
    setDraft(u.value)
    setStale(false)
    setEditorKey((k) => k + 1)
    setEditing(true)
    setRestored({ at: u.at, changed: u.base !== (a.updated_at ?? '') })
  }, [a.id])
  useEffect(() => {
    if (editing) {
      wasEditing.current = true
      if (!dirty) return clearUnsaved(unsavedKey)
      const t = setTimeout(() => writeUnsaved(unsavedKey, draft, a.updated_at ?? ''), 500)
      return () => clearTimeout(t)
    }
    // 只在从编辑里出来时删（打开页面那一刻还没进编辑，不能删，恢复要读它）
    if (wasEditing.current) { wasEditing.current = false; clearUnsaved(unsavedKey); setRestored(null) }
  }, [editing, draft, dirty])
  const discardRestored = () => { clearUnsaved(unsavedKey); setRestored(null); loadDraft(fromRow()); setEditing(false) }
  const saveEdit = () =>
    run('save', async () => {
      if (draftCtl.current?.dirty && !(await draftCtl.current.save())) throw new Error(tr('content.draft_save_failed'))
      if (!editing) return
      if (!draft.title.trim()) throw new Error(tr('content.need_title'))
      await dbPatch('articles', a.id, { ...patchOf(draft, type), updated_at: new Date().toISOString() })
      // 保存了还在编辑：存的就是现在的底稿（表里刷新回来和它一样，编辑框不重载、光标不丢）
      setBase(draft)
      setStale(false)
      setRestored(null)
    })

  // 有没保存的手动修改：先存再交给 AI，AI 才看得到
  const askAI = async () => {
    if (dirty && !(await saveEdit())) return
    setEditing(false)
    const id = await reviser.run({ article_id: a.id, note: note.trim() })
    if (id) {
      setAsking(false)
      setNote('')
    }
  }
  const startRewrite = async (to: ArticleType, req: string) => {
    if (dirty && !(await saveEdit())) return
    const id = await rewriter.run({ article_id: a.id, type: to, note: req })
    if (id) setRewritingOpen(false)
  }
  // 转换：不经过 AI，按类型换字段格式另存一篇（core/local/convert.ts），好了直接打开新的
  const convertTo = async (to: ArticleType) => {
    if (dirty && !(await saveEdit())) return
    const r = await runLocal<{ article_id: string }>('convert.toType', { article_id: a.id, type: to })
    setRewritingOpen(false)
    onChanged()
    open(r.article_id)
  }
  // 有文件夹的（自媒体的内容都有）：没有「要发的内容」这一块，发布时挑发成什么、用文件夹里的哪些文件（FolderPublish）
  const hasFolder = !!work
  const [picking, setPicking] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const retitle = async (title: string) => {
    setRenaming(false)
    if (!title.trim() || title.trim() === a.title) return
    try { await runLocal('folder.retitle', { article_id: a.id, title }); onChanged() } catch (e) { toast((e as Error).message) }
  }
  // 发布前有没保存的修改：先存，发出去的是保存后的内容
  const openPublish = async () => {
    if (hasFolder) { setPicking(true); return }
    if (dirty && !(await saveEdit())) return
    setEditing(false)
    setPublishing(true)
  }
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent'

  return (
    <div className="space-y-5">
      {/* z-30：要盖过文件夹里吸顶的「富文本 / 源码 / 保存」那排（z-20），不然「更多」菜单被它挡住 */}
      <div ref={headerRef} className="sticky -top-4 -mx-4 -mt-4 px-4 md:-mx-6 md:px-6 z-30 border-b border-border bg-background py-2 sm:py-3">
        {/* 左边的箭头回列表（顶栏面包屑的「内容中心」也行）；右边是状态和操作。外面这条的 -mt-4 抵掉滚动区的上内边距 */}
        {/* 手机上排成一行（按钮只留图标，发布留字）：两行吸顶的话正文就只剩半屏 */}
        <div className="flex items-center justify-between gap-2 sm:flex-wrap sm:gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {/* 文件夹里打开着文件：先退回点进来的地方（全部文件、某个目录），再回内容列表 */}
            <Button variant="ghost" size="icon-sm" onClick={back} aria-label={tr('content.back')} title={tr('content.back')} className="-ml-2 shrink-0 text-muted-foreground"><ArrowLeft /></Button>
            {/* 手机上一行放不下：状态收进「更多」菜单 */}
            <div className="hidden sm:block">{statusControl ?? <CreatorStatus article={a} status={displayStatus as ContentStatus} onChanged={onChanged} disabled={locked} />}</div>
          </div>
          <div className="flex shrink-0 items-center justify-end gap-1.5 sm:flex-wrap sm:gap-2">
            {/* 编辑中：取消（有没存的）/ 完成、保存；没在编辑但稿子改了：编辑、保存。保存一次存正文和稿子 */}
            {editing && <Button variant="ghost" size="sm" disabled={busy === 'save'} onClick={() => { draftCtl.current?.discard(); setEditing(false) }}>{anyDirty ? tr('common.cancel') : tr('content.edit_done')}</Button>}
            {!editing && !hasFolder && <Button variant="outline" size="sm" onClick={startEdit} disabled={locked}><Pencil />{tr('content.edit')}</Button>}
            {(editing || draftDirty) && <Button size="sm" variant="outline" successLabel={tr('ui.saved')} onClick={saveEdit} disabled={locked || !anyDirty}>{tr('common.save')}</Button>}
            {/* 能「在这篇上做」的模板：改正文也在「交给 AI」里说，不单独一个「AI 修改」 */}
            {!work && <Button size="sm" variant="outline" onClick={() => setAsking(true)} disabled={locked || !reviser.shuttle}><Sparkles />{tr('content.ask_ai')}</Button>}
            <Button size="sm" variant="outline" onClick={() => setAiOpen(work ? {} : { mode: 'new' })} disabled={locked || !rewriter.shuttle} title={work ? tr('article.ai') : tr('article.rewrite')} aria-label={work ? tr('article.ai') : tr('article.rewrite')}>{work ? <Wand2 /> : <Repeat2 />}<span className="hidden sm:inline">{work ? tr('article.ai') : tr('article.rewrite')}</span></Button>
            <Button size="sm" feedback={false} onClick={() => void openPublish()} disabled={locked}><Send />{tr('article.publish')}</Button>
            <div ref={moreRef} className="relative">
              <Button size="sm" variant="ghost" onClick={() => { const r = moreRef.current?.getBoundingClientRect(); setMoreLeft(!!r && r.right < 224 + 8); setMoreOpen((v) => !v); setConfirmDel(false) }} aria-haspopup="menu" aria-expanded={moreOpen} aria-controls={`article-more-${a.id}`} aria-label={tr('content.more_actions')} title={tr('content.more_actions')}>
                <MoreHorizontal className="sm:hidden" /><span className="hidden sm:inline">{tr('content.more_actions')}</span><ChevronDown className="hidden size-3.5 sm:block" />
              </Button>
              {moreOpen && <div id={`article-more-${a.id}`} role="menu" aria-label={tr('content.more_actions')} className={cx('absolute top-full z-40 mt-2 w-56 rounded-xl border border-border bg-popover p-1.5 text-sm text-popover-foreground shadow-xl', moreLeft ? 'left-0' : 'right-0')}
                onKeyDown={(e) => {
                  if (e.key === 'Tab') { setMoreOpen(false); return }
                  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
                  e.preventDefault()
                  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'))
                  const current = items.indexOf(document.activeElement as HTMLElement)
                  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
                  items[next]?.focus()
                }}>
                {/* 手机上状态在这里改（头部放不下），和 ArticleStatus 一样存 manual_status */}
                {!statusControl && <div className="sm:hidden">
                  <div className="px-3 pt-1 pb-1.5 text-xs text-muted-foreground">{tr('content_status.title')}</div>
                  {([
                    ['auto', manualStatus === 'auto' ? tr('content_status.auto_label', { status: tr(displayStatus === 'published' ? 'content.a_published' : 'content.a_draft') }) : tr('content_status.auto'), RefreshCw],
                    ['draft', tr('content.a_draft'), FilePenLine],
                    ['published', tr('content.a_published'), CheckCircle2],
                  ] as const).map(([v, label, Icon]) => (
                    <button key={v} type="button" role="menuitemradio" aria-checked={manualStatus === v} disabled={locked || !!busy} className={cx(item, 'disabled:cursor-default disabled:opacity-50')} onClick={() => { setMoreOpen(false); if (v === manualStatus) return; if (v === 'published') setRecording('mark'); else void setManualStatus(v) }}>
                      <Icon className="size-4" /><span className="min-w-0 flex-1">{label}</span>{manualStatus === v && <Check className="size-4 text-primary-text" />}
                    </button>
                  ))}
                  <div role="separator" className="my-1 border-t border-border" />
                </div>}
                <button type="button" role="menuitem" className={item} onClick={() => { setMoreOpen(false); setRecording('add') }}><ClipboardCheck className="size-4" />{tr('manual_pub.add_menu')}</button>
                <button type="button" role="menuitem" className={item} onClick={() => { setMoreOpen(false); void copyRefs([refOf('articles', a.id)]) }}><AtSign className="size-4" />{tr('files.copy_ref')}</button>
                {(reviser.task?.prompt_file || reviser.task?.prompt_has_default) && <><button type="button" role="menuitem" className={item} onClick={() => { setMoreOpen(false); setRequirementsOpen(true) }}><SlidersHorizontal className="size-4" />{tr('content.revise_req_btn')}</button></>}
                <div role="separator" className="my-1 border-t border-border" />
                <button type="button" role="menuitem" disabled={locked} className={cx(item, 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10 disabled:cursor-default disabled:opacity-50')} onClick={() => {
                  if (!confirmDel) { setConfirmDel(true); return }
                  void run('del', async () => {
                    await removeArticle(a, posts, pubs)
                    onBack()
                  })
                }}><Trash2 className="size-4" />{confirmDel ? tr('content.del_confirm') : tr('content.del')}</button>
              </div>}
            </div>
          </div>
        </div>
      </div>
      {(error || reviser.error || rewriter.error) && <Notice tone="error">{error || reviser.error || rewriter.error}</Notice>}
      <TaskRunning runs={revising} title={() => tr('content.revising_ai')} desc={tr('content.revising_desc')} />
      <TaskRunning runs={rewriting} title={(r) => tr('article.rewriting', { type: TYPE_META[(r.input?.type as ArticleType) ?? 'post']?.label ?? '' })} desc={tr('article.rewriting_desc')} />
      {!revising.length && reviser.task?.last && !reviser.task.last.ok && reviser.task.last.input?.article_id === a.id && <TaskFailed task={reviser.task} />}
      {!rewriting.length && rewriter.task?.last && !rewriter.task.last.ok && rewriter.task.last.input?.article_id === a.id && <TaskFailed task={rewriter.task} />}
      {rewritten && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
        <Repeat2 className="size-4 shrink-0 text-primary-text" />
        <span className="min-w-0 flex-1">{tr('article.rewritten', { type: TYPE_META[typeOf(rewritten)].label, title: rewritten.title })}</span>
        <Button size="sm" onClick={() => { markSeen(); open(rewritten.id) }}>{tr('article.open_rewritten')}</Button>
        <Button size="icon-sm" variant="ghost" aria-label={tr('article.dismiss')} title={tr('article.dismiss')} onClick={markSeen} className="text-muted-foreground"><X /></Button>
      </div>}

      {/* 和顶上的按钮左右对齐，不居中限宽；顶上那条吸在 -1rem（抵掉滚动区的上内边距），露出来的高度是它的高度减 1rem */}
      {/* 恢复了上次没保存的修改：放在最上面的横幅 */}
      {((restored && editing) || draftRestoredAt > 0) && (
        <Notice tone="info">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1">{tr('content.restored', { ago: fmtTime(new Date(Math.min(...[restored && editing ? restored.at : 0, draftRestoredAt].filter(Boolean))).toISOString()) })}{restored?.changed && editing && ` ${tr('content.restored_changed')}`}</span>
            <Button size="sm" variant="outline" onClick={() => { draftCtl.current?.discard(); if (restored) discardRestored() }}>{tr('content.restored_discard')}</Button>
          </div>
        </Notice>
      )}
      {/* 最上面是这条内容的名字（双击改名，文件夹跟着改），下面是文件夹，再下面是发布记录 */}
      {hasFolder && (renaming
        ? <RenameInput value={a.title} onDone={(v) => void retitle(v)} onCancel={() => setRenaming(false)} className="h-11 text-2xl font-semibold" />
        : <h1 className="cursor-text text-2xl leading-snug font-semibold tracking-tight text-balance" title={tr('folder.title_hint')} onDoubleClick={() => !locked && setRenaming(true)}>{a.title || tr('versions.untitled')}</h1>)}
      {/* 文件夹里的编辑器：保存那排和工具条吸在顶上这条下面（--page-top，Folder.tsx） */}
      {work && <div style={{ '--page-top': `calc(${headerH}px - 1rem)` } as CSSProperties}><work.Panel article={a} all={all} open={open} onChanged={onChanged} file={file} setFile={setFile} /></div>}
      {!hasFolder && <article className="w-full min-w-0" style={{ '--sticky-top': `calc(${headerH}px - 1rem)` } as CSSProperties}>
        {editing ? (
          <div className="space-y-3">
            {stale && (
              <Notice>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">{tr('content.stale')}</span>
                  <Button size="sm" variant="outline" onClick={() => loadDraft(fromRow())}>{tr('content.stale_load')}</Button>
                </div>
              </Notice>
            )}
            <ArticleEditor type={type} draft={draft} setDraft={setDraft} editorKey={editorKey} />
          </div>
        ) : (
          // 看的时候加一圈边框，内边距和编辑器的正文一样（px-5 py-4），切到修改时正文不跳；改的时候不要这圈
          <div className="rounded-lg border border-border px-5 py-4">
            <h1 className="text-2xl leading-snug font-semibold tracking-tight text-balance">{a.title}</h1>
            <div className="mt-2"><ArticleTime label={tr('content.updated')} value={a.updated_at || a.created_at} /></div>
            {a.source_doc && <DocSource a={a} onChanged={onChanged} />}
            <ArticleView a={a} />
          </div>
        )}
        {(source || derived.length > 0) && <div className="mt-6 space-y-1.5 border-t border-border pt-4 text-sm">
          {source && <p className="text-muted-foreground">{tr('article.from_source')}<button type="button" onClick={() => open(source.id)} className="ml-1 cursor-pointer text-primary-text hover:underline">{source.title}</button></p>}
          {derived.length > 0 && <div><p className="text-muted-foreground">{tr('article.derived')}</p><ul className="mt-1 space-y-1">{derived.map((d) => <li key={d.id} className="flex items-center gap-2"><TypeBadge type={typeOf(d)} /><button type="button" onClick={() => open(d.id)} className="min-w-0 cursor-pointer truncate text-left text-primary-text hover:underline">{d.title}</button></li>)}</ul></div>}
        </div>}
        <footer className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4"><ArticleTime label={tr('content.created')} value={a.created_at} /><ArticleTime label={tr('content.updated')} value={a.updated_at || a.created_at} /></footer>
      </article>}

      {inspiration && <InspirationReferences ctx={ctx} targetType="article" targetId={a.id} onChanged={onChanged} />}
      <PublishRecords ctx={ctx} article={a} posts={posts} pubs={pubs} focus={focus} onChanged={onChanged} onPublish={openPublish} linkedRecords={publicationLinks ?? (hasManual ? <ManualRecords article={a} focus={focus} onChanged={onChanged} onAdd={() => setRecording('add')} /> : undefined)} detailed={hasFolder} />
      <ManualPublishDialog open={!!recording} article={a} markPublished={recording === 'mark'} onClose={() => setRecording('')} onSaved={onChanged} />

      {hasFolder && <FolderPublish open={picking} ctx={ctx} article={a} onClose={() => { setPicking(false); onChanged() }} />}
      <PublishDialog open={publishing} ctx={ctx} article={a} posts={posts} pubs={pubs} scope={publishScope} onClose={() => { setPublishing(false); onChanged() }} onRewrite={() => setRewritingOpen(true)} />
      <RewriteDialog open={!!aiOpen} article={a} starting={rewriter.starting} error={rewriter.error} onClose={() => setAiOpen(null)} onStart={startRewrite} onConvert={convertTo}
        initialMode={aiOpen?.mode} initialPreset={aiOpen?.preset}
        onWork={work ? async (note) => { if (dirty && !(await saveEdit())) return; await startWork(work, a.id, note); setAiOpen(null) } : undefined}
        onFork={work ? async (note) => { if (dirty && !(await saveEdit())) return; const id = await forkContent(work, a, note); setAiOpen(null); onChanged(); open(id) } : undefined} />
      <TaskRequirements task={reviser.task} onSaved={reviser.setTask} title={tr('content.revise_req_title')} hint={tr('content.revise_req_hint')} open={requirementsOpen} onOpenChange={(o) => { setRequirementsOpen(o); if (!o) moreRef.current?.querySelector('button')?.focus() }} />
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={tr('content.ask_ai')}
        footer={
          <>
            <Button variant="outline" onClick={() => setAsking(false)}>
              {tr('common.cancel')}
            </Button>
            <Button onClick={askAI} disabled={!note.trim() || reviser.starting || busy === 'save'}>
              {(reviser.starting || busy === 'save') && <Loader className="animate-spin" />}
              {tr('content.ask_ai_submit')}
            </Button>
          </>
        }
      >
        <Field label={tr('content.ask_ai_label')} hint={dirty ? tr('content.ask_ai_hint_dirty') : tr('content.ask_ai_hint')}>
          <textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={5} className={`${inputCls} py-2`} placeholder={tr('content.note_ph')} />
        </Field>
      </Dialog>
    </div>
  )
}

function ArticleTime({ label, value }: { label: string; value?: string }) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return null
  const date = new Date(value)
  return <span className="text-xs leading-relaxed text-muted-foreground">{label} <time dateTime={value} title={date.toLocaleString(numLocale())}>{date.toLocaleString(numLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time></span>
}

function Topics({ ctx, list, onChanged, writer, suggester, onWrite, inspiration = false, initialTopic, onTopicClose }: { inspiration?: boolean; initialTopic?: string; onTopicClose?: () => void; ctx: Ctx; list: Topic[] | null; onChanged: () => void; writer: Writer; suggester: Writer; onWrite: (input: { topic_id?: string; channel_id?: string }) => void }) {
  // 长文参照这个网站的写法（content.context 的 channel_id）
  const site = ctx.channels.find((c) => c.type === 'creght_site')
  const [adding, setAdding] = useState(false)
  const [briefTopic, setBriefTopic] = useState<Topic | null>(null)
  const [referenceTopic, setReferenceTopic] = useState<Topic | null>(null)
  useEffect(() => { if (initialTopic && list) setBriefTopic(list.find((t) => t.id === initialTopic) || null) }, [initialTopic, list])
  const [title, setTitle] = useState('')
  const [angle, setAngle] = useState('')
  const [error, setError] = useState('')
  const [showDone, setShowDone] = useState(false)
  // 出选题弹窗里的要求；null 是没打开。GEO 页「写成选题」带 channel_id，不算在这里
  const [topicReq, setTopicReq] = useState<string | null>(null)
  const suggesting = suggester.task?.running.find((r) => !r.input?.channel_id)
  const startTopics = async () => {
    const req = topicReq?.trim()
    const id = await suggester.run(req ? { topic_requirements: req } : {})
    if (id) { setTopicReq(null); openChat(id) }
  }

  const add = async () => {
    try {
      await dbCreate('topics', { title: title.trim(), angle: angle.trim(), source: 'manual', status: 'idea' })
      setTitle('')
      setAngle('')
      setAdding(false)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  const setStatus = async (t: Topic, status: TopicStatus) => {
    try {
      await dbPatch('topics', t.id, { status })
      onChanged()
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  if (!list) return <Skeleton className="h-40 rounded-xl" />
  const active = list.filter((t) => t.status === 'idea' || t.status === 'writing')
  const rest = list.filter((t) => t.status === 'done' || t.status === 'dropped')
  // 点开选题：整页填写作简报，代替列表
  if (briefTopic) return <WritingBriefPage key={briefTopic.id} ctx={ctx} topic={briefTopic} defaults={{ language: '', channels: '' }} translate={false} onClose={() => { setBriefTopic(null); onTopicClose?.() }} onChanged={onChanged} onWrite={() => onWrite({ topic_id: briefTopic.id, channel_id: site?.id })} />

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {suggesting ? (
          <Button variant="outline" size="sm" onClick={() => openChat(suggesting.chat_id)}>
            <Loader className="animate-spin" /> {tr('task.running')} · {tr('task.view')}
          </Button>
        ) : (
          <Button size="sm" disabled={!suggester.shuttle || !suggester.task || suggester.starting} onClick={() => setTopicReq('')}>
            <Sparkles /> {tr('content.gen_topics')}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
          <Plus /> {tr('content.add_manual')}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {/* 出一批选题：先弹窗写这一批的额外要求，默认写法当 placeholder 给用户看；不填就照默认出 */}
      <Dialog open={topicReq !== null} onClose={() => setTopicReq(null)} title={tr('content.gen_topics')} width={640} footer={<><Button variant="ghost" onClick={() => setTopicReq(null)}>{tr('common.cancel')}</Button><Button onClick={startTopics} disabled={suggester.starting}>{suggester.starting ? <Loader className="animate-spin" /> : <Sparkles />}{tr('content.start_topics')}</Button></>}>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{tr('content.topics_one_time_hint')}</p>
          <Field label={tr('content.topics_one_time')}><textarea autoFocus value={topicReq ?? ''} placeholder={suggester.task?.prompt ?? ''} onChange={(e) => setTopicReq(e.target.value)} rows={10} className={cx(inputCls, 'py-2 leading-relaxed')} /></Field>
          {suggester.error && <Notice tone="error">{suggester.error}</Notice>}
        </div>
      </Dialog>

      {active.length === 0 ? (
        <Notice>{tr('content.topics_empty')}</Notice>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          {active.map((t) => (
            <div key={t.id} className="flex flex-col items-start gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:flex-row">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button className="cursor-pointer text-left text-sm font-medium hover:text-primary-text" onClick={() => setBriefTopic(t)}>{t.title}</button>
                  <Badge tone={TOPIC_STATUS[t.status]?.tone}>{TOPIC_STATUS[t.status]?.label}</Badge>
                  {t.source === 'agent' && <span className="text-[10px] text-muted-foreground">{tr('content.by_agent')}</span>}
                  {t.source === 'search' && (
                    <span className="rounded border border-border px-1.5 py-px text-[10px] text-muted-foreground" title={t.search_position ? tr('content.search_pos', { n: t.search_position }) : undefined}>
                      {tr('content.from_search')}{t.search_impressions ? tr('content.impressions', { n: t.search_impressions.toLocaleString(numLocale()) }) : ''}
                    </span>
                  )}
                </div>
                {t.angle && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t.angle}</p>}
                {t.keywords && <p className="mt-1 text-[11px] text-muted-foreground/80">{tr('content.keywords', { k: t.keywords })}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                <Button variant="ghost" size="sm" onClick={() => setBriefTopic(t)}>{tr('brief.brief')}</Button>
                {inspiration && <Button variant="ghost" size="sm" onClick={() => setReferenceTopic(t)}>{tr('inspiration.references')}</Button>}
                {t.status === 'idea' &&
                  (writer.task?.running.some((r) => r.input?.topic_id === t.id) ? (
                    <Badge tone="warn">
                      <Loader className="size-3 animate-spin" /> {TOPIC_STATUS.writing.label}
                    </Badge>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => onWrite({ topic_id: t.id, channel_id: site?.id })} disabled={!writer.shuttle || writer.starting}>
                      <Sparkles /> {tr('content.write_article')}
                    </Button>
                  ))}
                <Button variant="ghost" size="icon-sm" title={tr('content.drop')} aria-label={tr('content.drop')} onClick={() => setStatus(t, 'dropped')} className="text-muted-foreground">
                  <X />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {rest.length > 0 && (
        <div>
          <button onClick={() => setShowDone((v) => !v)} className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
            {showDone ? tr('content.collapse') : tr('content.rest_n', { n: rest.length })}
          </button>
          {showDone && (
            <ul className="mt-2 space-y-1">
              {rest.map((t) => (
                <li key={t.id} className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Badge tone={TOPIC_STATUS[t.status]?.tone}>{TOPIC_STATUS[t.status]?.label}</Badge>
                  <button className="min-w-0 cursor-pointer truncate text-left hover:text-primary-text" onClick={() => setBriefTopic(t)}>{t.title}</button>
                  {t.status === 'dropped' && (
                    <button onClick={() => setStatus(t, 'idea')} className="cursor-pointer text-xs text-primary-text hover:underline">
                      {tr('content.restore')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {referenceTopic && <Dialog open onClose={() => setReferenceTopic(null)} title={`${tr('inspiration.references')} · ${referenceTopic.title}`} width={700}><InspirationReferences ctx={ctx} targetType="topic" targetId={referenceTopic.id} /></Dialog>}
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title={tr('content.add_topic')}
        footer={
          <>
            <Button variant="outline" onClick={() => setAdding(false)}>
              {tr('common.cancel')}
            </Button>
            <Button onClick={add} disabled={!title.trim()}>
              {tr('common.add')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={tr('content.topic')}>
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={`${inputCls} h-9`} placeholder={tr('content.topic_ph')} />
          </Field>
          <Field label={tr('content.angle')} hint={tr('content.angle_hint')}>
            <textarea value={angle} onChange={(e) => setAngle(e.target.value)} rows={3} className={`${inputCls} py-2`} />
          </Field>
        </div>
      </Dialog>
    </div>
  )
}
