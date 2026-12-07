import { useState, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronDown, Clock, FilePen, Globe, Lightbulb, MessageSquareWarning, PenLine, RefreshCw, Search, TrendingDown, Wrench } from 'lucide-react'
import { cx } from './ui'
import { tr } from '../lib/i18n'

/**
 * 增长计划「本周要做」（2026-12-07 用户反馈：一行一个网址、看不出做到哪一步、同类的分成好几行）：
 * - 同一类的合成一组（它们本来就是一批一起做的），一组一个按钮；新内容、AI 纠错这类一件一件做的，组里每件自己的按钮；
 * - 网址只显示路径，原因用大白话（Google 的收录状态翻成人话）；
 * - 每组、每件写清现在到哪一步：待处理 → 草稿已写好 → 预览已做好，等你确认 → 已上线，等数据 → 有结果。
 */
const t = (key: string, args?: Record<string, any>) => tr('growth_plan.' + key, args)

type Item = Record<string, any>
type Batch = { id: string; status?: string; preview_url?: string }

/** 一件一件做的（各自的按钮）；其余同类一批做（一组一个按钮） */
const SINGLE = new Set(['new_content', 'brand', 'legacy', 'page'])
const ORDER = ['technical', 'indexing', 'low_ctr', 'striking', 'decay', 'retry', 'brand', 'new_content', 'page', 'legacy']
const ICON: Record<string, typeof Search> = { technical: Wrench, indexing: Globe, low_ctr: PenLine, striking: Search, decay: TrendingDown, retry: RefreshCw, brand: MessageSquareWarning, new_content: Lightbulb, page: FilePen, legacy: FilePen }

/** 网址只留路径（解码），首页写「首页」 */
export function shortPage(u?: string): string {
  if (!u) return ''
  try {
    const p = decodeURIComponent(new URL(u).pathname).replace(/\/$/, '')
    return p || t('home')
  } catch {
    return u
  }
}

/** Google 收录状态的大白话；认不出的原样返回 */
export function plainIndex(s?: string): string {
  const x = String(s || '')
  if (/crawled.*not indexed/i.test(x)) return t('idx_crawled')
  if (/discovered.*not indexed/i.test(x)) return t('idx_discovered')
  if (/unknown to google|not on google|neutral/i.test(x)) return t('idx_unknown')
  if (/duplicate|canonical|alternate/i.test(x)) return t('idx_duplicate')
  if (/noindex/i.test(x)) return t('idx_noindex')
  if (/redirect/i.test(x)) return t('idx_redirect')
  if (/404|not found/i.test(x)) return t('idx_404')
  if (/blocked|robots/i.test(x)) return t('idx_blocked')
  return x
}

type Stage = 'todo' | 'working' | 'draft' | 'preview' | 'waiting' | 'done'
function stageOf(item: Item, batches: Batch[]): Stage {
  if (item.status === 'done') return 'done'
  if (item.status === 'waiting') return 'waiting'
  const b = item.batch_id ? batches.find((x) => x.id === item.batch_id) : undefined
  if (b?.status === 'preview' && b.preview_url) return 'preview'
  if (b && b.status !== 'live') return 'draft'
  if (item.status === 'doing' || item.chat_id) return 'working'
  return 'todo'
}
const STAGE_CLS: Record<Stage, string> = {
  todo: 'bg-muted text-muted-foreground',
  working: 'bg-primary/10 text-primary-text',
  draft: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  preview: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  waiting: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  done: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
}
function StageChip({ s }: { s: Stage }) {
  return <span className={cx('inline-flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-medium', STAGE_CLS[s])}>{s === 'waiting' ? <Clock className="size-3" /> : s === 'done' ? <Check className="size-3" /> : null}{t('stage_' + s)}</span>
}

/** 一件事显示成一行用的标题和一句原因 */
function lineOf(item: Item): { title: string; why: string } {
  const page = shortPage(item.page)
  if (item.kind === 'indexing') return { title: page, why: plainIndex(item.why) }
  if (['low_ctr', 'striking', 'decay', 'retry'].includes(item.kind) && page) return { title: page, why: item.retry_note || item.why || '' }
  if (item.kind === 'brand') return { title: String(item.title || '').replace(/^[^:：]+[:：]\s*/, ''), why: item.why || '' }
  return { title: item.title || page, why: item.retry_note || item.why || '' }
}

export default function WeekBoard({ items, batches, action, done, total }: { items: Item[]; batches: Batch[]; action: (item: Item) => ReactNode; done: number; total: number }) {
  // 严重问题单独排最前，每件一组；其余按类型合组
  const groups: { key: string; kind: string; critical: boolean; items: Item[] }[] = []
  for (const it of items.filter((i) => i.critical)) groups.push({ key: it.id, kind: it.kind, critical: true, items: [it] })
  const rest = items.filter((i) => !i.critical)
  for (const kind of [...ORDER, ...new Set(rest.map((i) => i.kind))].filter((k, i, a) => a.indexOf(k) === i)) {
    const list = rest.filter((i) => i.kind === kind)
    if (list.length) groups.push({ key: kind, kind, critical: false, items: list })
  }
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div>
      <div className="flex items-center gap-3 px-5 pb-4">
        <div className="h-1.5 flex-1 overflow-hidden rounded bg-muted">
          <div className="h-full rounded bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t('progress', { done, total })}</span>
      </div>
      {groups.map((g) => (
        <Group key={g.key} g={g} batches={batches} action={action} />
      ))}
    </div>
  )
}

function Group({ g, batches, action }: { g: { kind: string; critical: boolean; items: Item[] }; batches: Batch[]; action: (item: Item) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const Icon = g.critical ? AlertTriangle : ICON[g.kind] ?? FilePen
  const single = SINGLE.has(g.kind)
  const stages = g.items.map((i) => stageOf(i, batches))
  const lead = g.items.find((i) => !['done', 'waiting'].includes(i.status)) ?? g.items[0]
  const allDone = stages.every((s) => s === 'done' || s === 'waiting')
  // 一组的进度：都在同一步就写那一步，不然写「2 件待处理 · 1 件草稿已写好」
  const counts = (['preview', 'draft', 'working', 'todo', 'waiting', 'done'] as Stage[]).map((s) => [s, stages.filter((x) => x === s).length] as const).filter(([, n]) => n)
  const est = g.items.reduce((n, i) => n + (Number(i.estimated_clicks) || 0), 0)
  const shown = open ? g.items : g.items.slice(0, 3)
  const title = g.critical ? g.items[0].title : t('kind_' + g.kind, { n: g.items.length })
  return (
    <div className={cx('border-t px-5 py-4', g.critical && 'border-l-2 border-l-amber-500 bg-amber-500/5', allDone && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <Icon className={cx('mt-0.5 size-4 shrink-0', g.critical ? 'text-amber-600' : 'text-muted-foreground')} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{title}</h3>
            {counts.length === 1 ? <StageChip s={counts[0][0]} /> : counts.map(([s, n]) => <span key={s} className="text-[11px] text-muted-foreground">{t('stage_n', { n, stage: t('stage_' + s) })}</span>)}
          </div>
          {g.critical ? (
            <p className="mt-1 text-sm text-muted-foreground">{shortPage(g.items[0].page) ? `${shortPage(g.items[0].page)} · ` : ''}{t('critical_why')}</p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">{t('kind_hint_' + g.kind)}{est > 0 ? ` · ${t('estimate_group', { n: Math.round(est) })}` : ''}</p>
          )}
        </div>
        {!single && !allDone && <div className="shrink-0">{action(lead)}</div>}
      </div>
      {!g.critical && (
        <ul className="mt-2 space-y-1.5 pl-7">
          {shown.map((it) => {
            const { title: line, why } = lineOf(it)
            const s = stages[g.items.indexOf(it)]
            return (
              <li key={it.id} className="flex items-start gap-2 text-sm">
                <div className="min-w-0 flex-1">
                  <span className="break-words" title={it.page || ''}>{line}</span>
                  {why && <span className="ml-2 text-xs text-muted-foreground">{why}</span>}
                  {!!it.evidence?.length && (
                    <details className="mt-0.5 text-xs text-muted-foreground">
                      <summary className="cursor-pointer select-none">{t('evidence', { n: it.evidence.length })}</summary>
                      <ul className="mt-1 space-y-0.5">
                        {it.evidence.map((e: any, n: number) => <li key={n}>{e.label || e.id}</li>)}
                        {it.formula && <li>{it.formula}</li>}
                        {it.page && <li className="break-all">{it.page}</li>}
                      </ul>
                    </details>
                  )}
                </div>
                {(single || counts.length > 1) && <StageChip s={s} />}
                {single && s !== 'done' && s !== 'waiting' && <div className="shrink-0">{action(it)}</div>}
              </li>
            )
          })}
        </ul>
      )}
      {!g.critical && g.items.length > 3 && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-2 ml-7 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary-text">
          {open ? t('less') : t('show_all', { n: g.items.length })}
          <ChevronDown className={cx('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      )}
    </div>
  )
}
