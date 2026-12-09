import { useState, type ReactNode } from 'react'
import { Check, ChevronDown, Eye, EyeOff, MessageCircle, RotateCcw, X } from 'lucide-react'
import { Badge, Button, cx, fmtTime, inputCls, type Tone } from './ui'
import { openChat, runLocal, type GeoResult, type GeoRun } from '../lib/shuttle'
import { openUrl } from './UrlDrawer'
import Markdown from './Markdown'
import { tr } from '../lib/i18n'

/**
 * AI 说错的纠正（表 geo_corrections，本机函数 geo.corrections / report / siteFixed / judge / share）：
 * 标出 → 改官网 → 下一轮检测后用户对照新回答判断改口没有 → 确认后给客户看。
 * 系统不判断对错（docs/ai-search.md「原则」），这里只把「官网改了以后的新回答」摆出来让用户判断。
 */
export type Correction = {
  id: string
  channel_id: string
  question_id: string
  question: string
  engine: string
  result_id?: string
  report?: string
  status: 'open' | 'site_fixed' | 'still_wrong' | 'corrected' | 'dismissed'
  site_fix_note?: string
  site_fixed_at?: string
  resolved_at?: string
  client_visible?: boolean
  client_confirmed_at?: string
  chat_id?: string
  created_at?: string
  updated_at?: string
  recheck?: { id: string; created_at?: string; answer: string; cited: boolean } | null
  awaiting?: boolean
}

export const loadCorrections = (channelId: string) => runLocal<{ items: Correction[] }>('geo.corrections', { channel_id: channelId }).then((r) => r.items ?? [])

/** 进度显示用的状态：site_fixed 再分成「等下一轮」和「有新回答，等你判断」 */
type Stage = 'open' | 'waiting' | 'judge' | 'still_wrong' | 'corrected' | 'dismissed'
const stageOf = (c: Correction): Stage => (c.status === 'site_fixed' ? (c.awaiting ? 'judge' : 'waiting') : c.status)
const STAGE_TONE: Record<Stage, Tone> = { open: 'bad', still_wrong: 'bad', waiting: 'primary', judge: 'warn', corrected: 'ok', dismissed: 'default' }

export function CorrectionTag({ c }: { c: Correction }) {
  const s = stageOf(c)
  return <Badge tone={STAGE_TONE[s]}>{tr(`geo.fix_s_${s}`)}</Badge>
}

/** 一条纠正：说错了什么 → 官网改了什么 → 新回答（等判断）→ 结论；旁边是这一步能做的事和「给客户看」 */
export function CorrectionBox({ c, engineName, onChanged, compact }: { c: Correction; engineName: string; onChanged: () => void; compact?: boolean }) {
  const s = stageOf(c)
  const [fixing, setFixing] = useState(false)
  const [note, setNote] = useState(c.site_fix_note ?? '')
  const [showNew, setShowNew] = useState(s === 'judge')
  const run = (fn: string, input: Record<string, unknown>) => runLocal(fn, input).then(onChanged)
  return (
    <div className={cx('space-y-2 rounded-lg border p-2.5 text-xs', s === 'open' || s === 'still_wrong' ? 'border-destructive/30' : s === 'judge' ? 'border-amber-500/40' : 'border-border')}>
      <div className="flex flex-wrap items-center gap-2">
        <CorrectionTag c={c} />
        {compact && <span className="font-medium">{engineName}</span>}
        {compact && <span className="min-w-0 flex-1 truncate text-muted-foreground">{c.question}</span>}
        <span className={cx('text-muted-foreground', !compact && 'ml-auto')}>{fmtTime(c.updated_at || c.created_at)}</span>
      </div>
      {c.report && (
        <p className="leading-relaxed">
          <span className="font-semibold">{tr('geo.fix_wrong')}</span>
          {c.report}
        </p>
      )}
      {c.site_fixed_at && (
        <p className="leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">{tr('geo.fix_site', { time: fmtTime(c.site_fixed_at) })}</span>
          {c.site_fix_note || tr('geo.fix_site_nonote')}
        </p>
      )}
      {s === 'waiting' && <p className="text-muted-foreground">{tr('geo.fix_wait', { engine: engineName })}</p>}
      {c.recheck && (
        <div className="rounded-md bg-muted/40 p-2">
          <button type="button" onClick={() => setShowNew((v) => !v)} aria-expanded={showNew} className="inline-flex cursor-pointer items-center gap-1 font-semibold">
            {tr('geo.fix_new_answer', { engine: engineName, time: fmtTime(c.recheck.created_at) })}
            <ChevronDown className={cx('size-3.5 transition-transform', showNew && 'rotate-180')} />
          </button>
          {showNew && (
            <div className="mt-1.5 max-h-56 overflow-y-auto pr-1 leading-relaxed">
              <Markdown text={c.recheck.answer || tr('common.none')} />
            </div>
          )}
        </div>
      )}
      {fixing && (
        <div className="space-y-2">
          <textarea autoFocus rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} py-2 text-xs`} placeholder={tr('geo.fix_note_ph')} />
          <div className="flex gap-2">
            <Button size="sm" fn="geo.siteFixed" onClick={() => run('geo.siteFixed', { id: c.id, note }).then(() => setFixing(false))}>
              <Check /> {tr('geo.fix_site_save')}
            </Button>
            <Button size="sm" variant="ghost" feedback={false} onClick={() => setFixing(false)}>
              {tr('common.cancel')}
            </Button>
          </div>
        </div>
      )}
      {!fixing && (
        <div className="flex flex-wrap items-center gap-2">
          {(s === 'open' || s === 'still_wrong') && (
            <Button size="sm" variant="outline" feedback={false} onClick={() => setFixing(true)}>
              <Check /> {tr('geo.fix_site_btn')}
            </Button>
          )}
          {s === 'judge' && c.recheck && (
            <>
              <Button size="sm" fn="geo.judge" onClick={() => run('geo.judge', { id: c.id, verdict: 'corrected', result_id: c.recheck!.id })}>
                <Check /> {tr('geo.fix_corrected')}
              </Button>
              <Button size="sm" variant="outline" fn="geo.judge" onClick={() => run('geo.judge', { id: c.id, verdict: 'still_wrong', result_id: c.recheck!.id })}>
                <X /> {tr('geo.fix_still_wrong')}
              </Button>
            </>
          )}
          {c.chat_id && (
            <Button size="sm" variant="ghost" feedback={false} onClick={() => openChat(c.chat_id!)} className="text-muted-foreground">
              <MessageCircle /> {tr('geo.fix_chat')}
            </Button>
          )}
          {s === 'dismissed' ? (
            <Button size="sm" variant="ghost" fn="geo.setCorrectionStatus" onClick={() => run('geo.setCorrectionStatus', { id: c.id, status: 'open' })} className="text-muted-foreground">
              <RotateCcw /> {tr('geo.fix_reopen')}
            </Button>
          ) : (
            <>
              {s !== 'corrected' && (
                <Button size="sm" variant="ghost" fn="geo.setCorrectionStatus" onClick={() => run('geo.setCorrectionStatus', { id: c.id, status: 'dismissed' })} className="text-muted-foreground">
                  {tr('geo.fix_dismiss')}
                </Button>
              )}
              {/* 给客户看：运营确认过才同步到客户后台（客户看到这条说错和处理进度） */}
              <Button size="sm" variant="ghost" fn="geo.share" onClick={() => run('geo.share', { id: c.id, visible: !c.client_visible })} className={cx('ml-auto', c.client_visible ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')} title={tr('geo.fix_share_hint')}>
                {c.client_visible ? <Eye /> : <EyeOff />} {c.client_visible ? tr('geo.fix_shared') : tr('geo.fix_share')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** 第 1 块顶上：所有纠正的进度（没结束的在前），一行一条，点开看全文和操作 */
export function CorrectionList({ items, nameOf, onChanged }: { items: Correction[]; nameOf: (k: string) => string; onChanged: () => void }) {
  const [all, setAll] = useState(false)
  if (!items.length) return null
  const order: Stage[] = ['judge', 'open', 'still_wrong', 'waiting', 'corrected', 'dismissed']
  const sorted = [...items].sort((a, b) => order.indexOf(stageOf(a)) - order.indexOf(stageOf(b)))
  const active = sorted.filter((c) => !['corrected', 'dismissed'].includes(c.status))
  const shown = all ? sorted : active.length ? active : sorted.slice(0, 3)
  return (
    <div className="space-y-2 rounded-xl border border-border bg-background p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold">{tr('geo.fix_title')}</span>
        <span className="text-muted-foreground">{tr('geo.fix_counts', { open: items.filter((c) => ['open', 'still_wrong'].includes(c.status)).length, judge: items.filter((c) => stageOf(c) === 'judge').length, waiting: items.filter((c) => stageOf(c) === 'waiting').length, done: items.filter((c) => c.status === 'corrected').length })}</span>
        {sorted.length > shown.length || all ? (
          <button type="button" onClick={() => setAll((v) => !v)} className="ml-auto cursor-pointer font-medium text-primary-text">
            {all ? tr('geo.fix_less') : tr('geo.fix_all', { n: sorted.length })}
          </button>
        ) : null}
      </div>
      <div className="space-y-2">
        {shown.map((c) => (
          <CorrectionBox key={c.id} c={c} engineName={nameOf(c.engine)} onChanged={onChanged} compact />
        ))}
      </div>
    </div>
  )
}

/**
 * 页面最上面的概况：推荐类问题里引用本站、提到品牌的比例（分母写清：问题 × AI，只算问到了的），AI 说错的纠正进度，
 * 每个 AI 每轮的可见度趋势。都是抽样问题的结果，不代表 AI 全部的回答
 */
export function GeoOverview({ rec, corr, runs, cols }: { rec: { cited: number; mentioned: number; total: number; questions: number }; corr: Correction[]; runs: GeoRun[]; cols: { key: string; name: string }[] }) {
  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—')
  const openN = corr.filter((c) => ['open', 'still_wrong'].includes(c.status)).length
  const judgeN = corr.filter((c) => stageOf(c) === 'judge').length
  const doneN = corr.filter((c) => c.status === 'corrected').length
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={tr('geo.ov_cited')} value={pct(rec.cited, rec.total)} sub={tr('geo.ov_of', { n: rec.cited, d: rec.total, q: rec.questions })} />
        <Stat label={tr('geo.ov_mentioned')} value={pct(rec.mentioned, rec.total)} sub={tr('geo.ov_of', { n: rec.mentioned, d: rec.total, q: rec.questions })} />
        <Stat label={tr('geo.ov_wrong')} value={String(openN + judgeN)} sub={tr('geo.ov_wrong_sub', { judge: judgeN, done: doneN, all: corr.filter((c) => c.status !== 'dismissed').length })} tone={openN + judgeN ? 'bad' : undefined} />
      </div>
      <Trend runs={runs} cols={cols} />
      <p className="text-[11px] text-muted-foreground">{tr('geo.ov_note')}</p>
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'bad' }) {
  return (
    <div className="rounded-xl border border-border bg-background px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cx('mt-1 text-2xl font-semibold tabular-nums', tone === 'bad' && 'text-destructive')}>{value}</div>
      <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>
    </div>
  )
}

const LINE = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#db2777', '#0891b2']

/** 每个 AI 每轮的可见度（推荐类问题被引用数 / 问到的推荐类问题数），最近 12 轮；只有一轮的不画线 */
function Trend({ runs, cols }: { runs: GeoRun[]; cols: { key: string; name: string }[] }) {
  const series = cols
    .map((c, i) => ({
      ...c,
      color: LINE[i % LINE.length],
      points: runs
        .filter((r) => (r.engine || 'perplexity') === c.key && r.finished_at && r.questions)
        .slice(0, 12)
        .reverse()
        .map((r) => ({ t: r.finished_at || r.created_at || '', v: Number(r.visibility ?? 0) })),
    }))
    .filter((s) => s.points.length > 1)
  if (!series.length) return null
  const W = 600
  const H = 90
  const n = Math.max(...series.map((s) => s.points.length))
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * (W - 16) + 8 : W / 2)
  const y = (v: number) => H - 8 - (Math.min(100, Math.max(0, v)) / 100) * (H - 16)
  return (
    <div className="rounded-xl border border-border bg-background px-4 py-3">
      <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="font-semibold">{tr('geo.ov_trend')}</span>
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} />
            {s.name} {s.points[s.points.length - 1].v}%
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-24 w-full" preserveAspectRatio="none" role="img" aria-label={tr('geo.ov_trend')}>
        {[0, 50, 100].map((v) => (
          <line key={v} x1={0} x2={W} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray={v ? '3 3' : undefined} vectorEffect="non-scaling-stroke" />
        ))}
        {series.map((s) => {
          const off = n - s.points.length
          return <polyline key={s.key} fill="none" stroke={s.color} strokeWidth={2} vectorEffect="non-scaling-stroke" points={s.points.map((p, i) => `${x(i + off)},${y(p.v)}`).join(' ')} />
        })}
      </svg>
    </div>
  )
}

/** 「AI 引用了本站哪些网页」：各问题在各 AI 上最新回答里引用到的本站网址，按被几个问题引用排；点网址打开网址详情 */
export function OwnPages({ rows, channelId, nameOf }: { rows: { url: string; questions: number; engines: string[] }[]; channelId: string; nameOf: (k: string) => string }): ReactNode {
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const shown = all ? rows : rows.slice(0, 8)
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-muted-foreground">{tr('geo.own_title', { n: rows.length })}</div>
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="px-3 py-2 font-medium">{tr('geo.own_page')}</th>
              <th className="w-24 px-3 py-2 text-right font-medium">{tr('geo.own_q')}</th>
              <th className="px-3 py-2 font-medium">{tr('geo.own_engines')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.url} className="border-b border-border last:border-b-0">
                <td className="max-w-0 px-3 py-2">
                  <button type="button" onClick={() => openUrl(channelId, r.url)} className="block w-full cursor-pointer truncate text-left text-primary-text hover:underline" title={r.url}>
                    {pathOf(r.url)}
                  </button>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{r.questions}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{r.engines.map(nameOf).join('、')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="cursor-pointer text-xs font-medium text-primary-text">
          {all ? tr('geo.fix_less') : tr('geo.fix_all', { n: rows.length })}
        </button>
      )}
    </div>
  )
}

const pathOf = (u: string) => {
  try {
    const p = new URL(u)
    return p.pathname || '/'
  } catch {
    return u
  }
}

/** 推荐类问题的比例：分母 = 问到了的「问题 × AI」（还没问的、问失败的不算） */
export function recStats(qs: { id: string }[], cols: { key: string }[], get: (q: string, e: string) => GeoResult | undefined) {
  let total = 0
  let cited = 0
  let mentioned = 0
  let questions = 0
  for (const q of qs) {
    let any = false
    for (const c of cols) {
      const r = get(q.id, c.key)
      if (!r) continue
      any = true
      total++
      if (r.cited) cited++
      if (r.cited || r.mentioned) mentioned++
    }
    if (any) questions++
  }
  return { total, cited, mentioned, questions }
}
