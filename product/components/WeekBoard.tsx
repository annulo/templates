import { useState, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, Eye, FilePen, Globe, Lightbulb, MessageSquareWarning, PenLine, Play, RefreshCw, Scale, Search, TrendingDown, Wrench } from 'lucide-react'
import { Button, cx } from './ui'
import { tr } from '../lib/i18n'

/**
 * 增长计划主页面的几块（2026-12-09 重新设计，界面稿 outputs/gsc-console-mockups/12-plan-*.png）：
 * 按「谁该动手」排，不按事情的类型排：需要你处理 → 本周交给助手 → 进行中 →（都做完了）→ 成果 → 还可以做（默认收起）。
 * 数据都来自 growth.board / batch.history / geo.corrections，这里只负责摆。
 */
const t = (key: string, args?: Record<string, any>) => tr('growth_plan.' + key, args)
const fmt = (n: any) => (n == null ? '—' : Math.round(n).toLocaleString())
type Item = Record<string, any>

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

/** 一件事的标题（「改标题和描述：/collections/dining-chairs」）和一句为什么 */
export function lineOf(item: Item): { title: string; why: string } {
  const page = shortPage(item.page)
  const prefix = t('kind_short_' + item.kind)
  if (['low_ctr', 'striking', 'decay', 'retry', 'indexing'].includes(item.kind) && page) return { title: `${prefix}：${page}`, why: item.kind === 'indexing' ? plainIndex(item.why) : item.retry_note || item.why || '' }
  if (item.kind === 'brand') return { title: `${prefix}：${String(item.title || '').replace(/^[^:：]+[:：]\s*/, '')}`, why: item.why || '' }
  return { title: item.title || page, why: item.retry_note || item.why || '' }
}

const ICON: Record<string, typeof Search> = { technical: Wrench, indexing: Globe, low_ctr: PenLine, striking: Search, decay: TrendingDown, retry: RefreshCw, brand: MessageSquareWarning, new_content: Lightbulb, page: FilePen, legacy: FilePen }
function Ic({ kind, tone = 'b' }: { kind?: string; tone?: 'a' | 'b' | 'c' | 'e' }) {
  const I = tone === 'c' ? AlertTriangle : ICON[kind ?? ''] ?? FilePen
  const cls = { a: 'bg-amber-500/15 text-amber-700', b: 'bg-primary/10 text-primary-text', c: 'bg-destructive/10 text-destructive', e: 'bg-muted text-muted-foreground' }[tone]
  return (
    <span className={cx('grid size-8 shrink-0 place-items-center rounded-lg', cls)}>
      <I className="size-4" />
    </span>
  )
}

export function Section({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
        <span className="flex-1" />
        {right}
      </div>
      {children}
    </section>
  )
}

/** 目标卡：一句话说清达没达成，旁边趋势线（有每日数据时）和目标虚线 */
export function GoalCard({ metric, plan, day, series, onDetails, empty }: { metric: any; plan: any; day?: number; series: number[]; onDetails: () => void; empty?: ReactNode }) {
  if (!plan) return <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-background p-5"><div className="flex-1 font-semibold">{t('no_goal')}</div>{empty}</div>
  const cur = metric?.current
  const target = metric?.target
  const reached = cur != null && target != null && (metric?.better === 'down' ? cur <= target : cur >= target)
  const gap = cur != null && target != null ? Math.abs(target - cur) : null
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-background px-5 py-4">
      <div>
        <div className="text-xs text-muted-foreground">{metric?.label ?? t('goal')}</div>
        <div className="mt-1 text-[28px] leading-none font-bold tabular-nums">
          {fmt(cur)} <span className="text-[15px] font-medium text-muted-foreground">/ {t('target')} {fmt(target)}</span>
        </div>
        <div className={cx('mt-1.5 text-sm', reached ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>{reached ? t('goal_reached') : gap != null ? t('goal_gap', { n: fmt(gap) }) : plan.summary}</div>
      </div>
      <Spark points={series} target={target} />
      <div className="ml-auto text-right text-xs leading-6 text-muted-foreground">
        {day ? <div>{t('day_of', { day })}</div> : null}
        {plan.next_checkpoint && <div>{t('next_checkpoint', { date: plan.next_checkpoint })}</div>}
        <button type="button" onClick={onDetails} className="cursor-pointer font-medium text-primary-text">{t('details')} →</button>
      </div>
    </div>
  )
}

function Spark({ points, target }: { points: number[]; target?: number }) {
  if (points.length < 2) return <span className="hidden flex-1 sm:block" />
  const W = 300
  const H = 44
  const mx = Math.max(...points, target ?? 0) * 1.35 || 1
  const y = (v: number) => H - 4 - (v / mx) * (H - 8)
  const pts = points.map((v, i) => `${((i / (points.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-11 min-w-40 flex-1" aria-hidden>
      {target != null && <line x1={0} x2={W} y1={y(target)} y2={y(target)} className="stroke-muted-foreground/50" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      <polyline fill="none" className="stroke-primary" strokeWidth={2} vectorEffect="non-scaling-stroke" points={pts} />
    </svg>
  )
}

/** 「需要你处理」的一张卡：动词开头的标题、说的是什么、依据，右边是按钮 */
export function NeedCard({ icon, verb, what, why, actions }: { icon: 'eye' | 'pen' | 'scale'; verb: string; what: ReactNode; why?: ReactNode; actions: ReactNode }) {
  const I = icon === 'eye' ? Eye : icon === 'scale' ? Scale : PenLine
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-amber-400/50 bg-amber-50/60 p-4 sm:flex-row sm:items-start dark:bg-amber-500/5">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-700"><I className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-bold">{verb}</div>
        <div className="mt-0.5 break-words">{what}</div>
        {why && <div className="mt-1.5 text-xs text-muted-foreground">{why}</div>}
      </div>
      <div className="flex shrink-0 flex-row gap-2 sm:w-44 sm:flex-col">{actions}</div>
    </div>
  )
}

/** 本周交给助手：一件一行；严重问题红色排第一 */
export function TodoList({ items, action }: { items: Item[]; action: (item: Item) => ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      {items.map((it) => {
        const { title, why } = lineOf(it)
        return (
          <div key={it.id} className={cx('flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t px-4 py-3 first:border-t-0', it.critical && 'bg-destructive/5')}>
            <Ic kind={it.kind} tone={it.critical ? 'c' : 'b'} />
            <div className="min-w-0 flex-1 basis-60">
              <div className={cx('font-semibold break-words', it.critical && 'text-destructive')} title={it.page || ''}>{title}</div>
              <div className="text-xs text-muted-foreground">{it.critical ? t('critical_why') : why}</div>
            </div>
            {it.estimated_clicks > 0 && <span className="text-xs whitespace-nowrap text-emerald-700 dark:text-emerald-400">{t('estimate_short', { n: fmt(it.estimated_clicks) })}</span>}
            <div className="shrink-0">{action(it)}</div>
          </div>
        )
      })}
    </div>
  )
}

/** 进行中：一条时间线，蓝点是助手在做，绿点是已上线等数据 */
export function Timeline({ rows }: { rows: { id: string; live: boolean; stage: string; title: string; when: string; action?: ReactNode }[] }) {
  return (
    <div className="rounded-xl border bg-background px-4 py-1.5">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed py-2.5 first:border-t-0">
          <span className={cx('size-2.5 shrink-0 rounded-full', r.live ? 'bg-emerald-500' : 'bg-primary')} />
          <div className="min-w-0 flex-1 text-sm"><b className="font-semibold">{r.stage}</b> · <span className="break-words">{r.title}</span></div>
          <span className="text-xs whitespace-nowrap text-muted-foreground">{r.when}</span>
          {r.action}
        </div>
      ))}
    </div>
  )
}

/** 这周都做完了：庆祝一下，给「再挑 3 件」 */
export function AllDone({ n, first, onMore, onCandidates }: { n: number; first?: string; onMore: ReactNode; onCandidates: () => void }) {
  return (
    <div className="rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-50 to-background px-5 py-7 text-center dark:from-emerald-500/10">
      <div className="text-2xl">🎉</div>
      <div className="mt-1 text-lg font-bold">{t('all_done', { n })}</div>
      <p className="mt-1 text-sm text-muted-foreground">{first ? t('all_done_sub', { date: first }) : t('all_done_sub_nodate')}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {onMore}
        <Button variant="outline" feedback={false} onClick={onCandidates}>{t('see_candidates')}</Button>
      </div>
    </div>
  )
}

/** 成果：已上线的改动按结论统计一条色条，加最近几条结果 */
export function Results({ changes }: { changes: any[] }) {
  const [all, setAll] = useState(false)
  if (!changes.length) return null
  const better = changes.filter((c) => c.status === 'reviewed' && c.verdict === 'better').length
  const flat = changes.filter((c) => c.status === 'reviewed' && c.verdict === 'flat').length
  const worse = changes.filter((c) => c.status === 'reviewed' && c.verdict === 'worse').length
  const wait = changes.length - better - flat - worse
  const seg = [
    [better, 'bg-emerald-500', t('r_better', { n: better })],
    [flat, 'bg-slate-300', t('r_flat', { n: flat })],
    [worse, 'bg-red-400', t('r_worse', { n: worse })],
    [wait, 'bg-blue-200', t('r_wait', { n: wait })],
  ] as const
  const reviewed = changes.filter((c) => c.status === 'reviewed')
  const shown = all ? changes : reviewed.slice(0, 3)
  return (
    <Section title={t('results')} sub={t('results_sub', { n: changes.length })} right={<button type="button" onClick={() => setAll((v) => !v)} className="cursor-pointer text-sm text-primary-text">{all ? t('less') : t('see_all')}</button>}>
      <div className="rounded-xl border bg-background px-4 py-3.5">
        <div className="flex h-2 overflow-hidden rounded">
          {seg.map(([n, cls], i) => (n ? <i key={i} className={cls} style={{ width: `${(n / changes.length) * 100}%` }} /> : null))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {seg.map(([, cls, label], i) => (
            <span key={i} className="inline-flex items-center gap-1.5"><i className={cx('inline-block size-2 rounded-sm', cls)} />{label}</span>
          ))}
        </div>
        <div className="mt-2">
          {shown.map((c) => (
            <div key={c.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-t py-2 text-sm">
              <span className="min-w-0 break-words">{c.title}</span>
              <span className={cx('text-xs', c.verdict === 'better' ? 'font-semibold text-emerald-700 dark:text-emerald-400' : c.verdict === 'worse' ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                {c.status === 'waiting' ? t('waiting_until', { date: String(c.review_at || '').slice(5, 10) }) : c.summary || t('r_' + (c.verdict || 'wait'), { n: '' }).trim()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Section>
  )
}

/** 还可以做：默认收成一行；展开按类型分组，每条写具体依据 */
export function Candidates({ items, open, setOpen, onAdd, onDismiss }: { items: Item[]; open: boolean; setOpen: (v: boolean) => void; onAdd: (it: Item) => void; onDismiss: (it: Item) => void }) {
  const [more, setMore] = useState<Record<string, boolean>>({})
  if (!items.length) return null
  const kinds = [...new Set(items.map((i) => i.kind))]
  const count = (k: string) => items.filter((i) => i.kind === k).length
  if (!open)
    return (
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-background px-4 py-3.5 text-sm">
        <b>{t('candidates_n', { n: items.length })}</b>
        {kinds.map((k) => <span key={k} className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">{t('kind_short_' + k)} {count(k)}</span>)}
        <span className="flex-1" />
        <span className="text-xs text-muted-foreground">{t('candidates_hint')}</span>
        <button type="button" onClick={() => setOpen(true)} className="inline-flex cursor-pointer items-center gap-1 text-primary-text">{t('expand')} <ChevronDown className="size-3.5" /></button>
      </div>
    )
  return (
    <Section title={t('backlog')} sub={t('candidates_sub', { n: items.length })} right={<button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-sm text-primary-text">{t('collapse')}</button>}>
      <div className="overflow-hidden rounded-xl border bg-background">
        {kinds.map((k) => {
          const list = items.filter((i) => i.kind === k)
          const shown = more[k] ? list : list.slice(0, 5)
          return (
            <div key={k}>
              <div className="border-t bg-muted/30 px-4 py-2 text-xs font-semibold text-muted-foreground first:border-t-0">{t('kind_short_' + k)} · {list.length}</div>
              {shown.map((it) => {
                const { title, why } = lineOf(it)
                const ev = (it.evidence || []).map((e: any) => e.label).filter(Boolean)
                const basis = it.kind === 'new_content' && ev.length ? ev.slice(0, 2).join(' · ') : why
                return (
                  <div key={it.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3">
                    <Ic kind={it.kind} tone={it.kind === 'new_content' ? 'b' : 'e'} />
                    <div className="min-w-0 flex-1 basis-60">
                      <div className="font-semibold break-words">{title}{it.recommendation && <span className="ml-1.5 rounded bg-muted px-1.5 py-px align-[1px] text-[11px] font-medium text-muted-foreground">{t('rec_' + it.recommendation)}</span>}</div>
                      <div className="text-xs break-words text-muted-foreground">{basis}</div>
                    </div>
                    {it.estimated_clicks > 0 && <span className="text-xs text-emerald-700 dark:text-emerald-400">{t('estimate_short', { n: fmt(it.estimated_clicks) })}</span>}
                    <Button size="sm" variant="outline" onClick={() => onAdd(it)}>{t('add')}</Button>
                    <Button size="sm" variant="ghost" onClick={() => onDismiss(it)}>{t('dismiss')}</Button>
                  </div>
                )
              })}
              {list.length > 5 && (
                <button type="button" onClick={() => setMore((m) => ({ ...m, [k]: !m[k] }))} className="w-full cursor-pointer border-t py-2.5 text-center text-sm text-primary-text">
                  {more[k] ? t('less') : t('show_more', { n: list.length - 5 })}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </Section>
  )
}

export const PlayIcon = Play
