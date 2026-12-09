import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, CheckCircle2, FilePenLine, Loader, Plus, RefreshCw, Trash2 } from 'lucide-react'
import Select from './Select'
import PlatformLink from './PlatformLink'
import { Button, Dialog, Field, cx, fmtTime, inputCls, toast } from './ui'
import { dbPatch, type Article } from '../lib/shuttle'
import { tr } from '../lib/i18n'
import type { ContentStatus } from '../lib/articleStatus'
import { manualPlatforms, parseManualPosts, platformOf, type ManualPost } from '../lib/manualPosts'

/**
 * 自媒体的「手动登记发布」（docs/manual-publish.md）：小红书、抖音、视频号、公众号没法自动发，
 * 用户自己发完，在这里把内容标成已发布、记下发到了哪些平台（可带链接、日期）。存在 articles.manual_posts。
 */

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// 选的是今天就用现在，别的日子取那天中午（不跨时区跳日子）
const isoOf = (day: string) => {
  if (!day || day === today()) return new Date().toISOString()
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12).toISOString()
}

/** 内容状态下拉：选「已发布」先弹窗登记发到了哪些平台（也可以不选平台直接标） */
export function CreatorStatus({ article, status, onChanged, disabled = false }: { article: Article; status: ContentStatus; onChanged: () => void | Promise<void>; disabled?: boolean }) {
  const [saving, setSaving] = useState(false)
  const [marking, setMarking] = useState(false)
  const manual = article.manual_status === 'draft' || article.manual_status === 'published' ? article.manual_status : 'auto'
  const change = async (value: 'auto' | ContentStatus) => {
    if (saving || disabled || value === manual) return
    if (value === 'published') { setMarking(true); return }
    setSaving(true)
    try {
      await dbPatch('articles', article.id, { manual_status: value === 'auto' ? '' : value, updated_at: new Date().toISOString() })
      await onChanged()
      toast(tr('content_status.saved'))
    } catch (e) { toast((e as Error).message, 'error') }
    finally { setSaving(false) }
  }
  return <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} aria-busy={saving} inert={saving || disabled} className={saving || disabled ? 'opacity-60' : ''}>
    <Select<'auto' | ContentStatus> value={manual} onChange={(value) => void change(value)} variant="inline" align="right" ariaLabel={tr('content_status.change', { title: article.title })} title={tr('content_status.title')} className="min-w-28" options={[
      { value: 'auto', label: manual === 'auto' ? tr('content_status.auto_label', { status: tr(status === 'published' ? 'content.a_published' : 'content.a_draft') }) : tr('content_status.auto'), sub: tr('content_status.auto_hint'), icon: <RefreshCw className="size-3.5" /> },
      { value: 'draft', label: tr('content.a_draft'), sub: tr('content_status.draft_hint'), icon: <FilePenLine className="size-3.5" /> },
      { value: 'published', label: tr('content.a_published'), sub: tr('manual_pub.status_hint'), icon: <CheckCircle2 className="size-3.5" /> },
    ]} />
    <ManualPublishDialog open={marking} article={article} markPublished onClose={() => setMarking(false)} onSaved={onChanged} />
  </div>
}

/**
 * 登记发布的弹窗。markPublished：从状态下拉进来的，保存时同时把内容标成已发布（平台可以一个不选）；
 * 从发布记录「登记」进来的至少要选一个平台，内容状态跟着变成已发布。
 */
export function ManualPublishDialog({ open, article, markPublished = false, onClose, onSaved }: { open: boolean; article: Article; markPublished?: boolean; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [picked, setPicked] = useState<string[]>([])
  const [other, setOther] = useState('')
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [day, setDay] = useState(today())
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setPicked([]); setOther(''); setUrls({}); setDay(today()) } }, [open])
  const existing = parseManualPosts(article.manual_posts)
  const platforms = manualPlatforms()
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))
  const keys = picked.filter((k) => k !== 'other' || other.trim())
  const canSave = markPublished || keys.length > 0
  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    try {
      const at = isoOf(day)
      const added: ManualPost[] = keys.map((k) => ({
        id: Math.random().toString(36).slice(2, 10),
        platform: k,
        ...(k === 'other' ? { name: other.trim() } : {}),
        ...(urls[k]?.trim() ? { url: urls[k].trim() } : {}),
        published_at: at,
      }))
      const all = [...existing, ...added]
      await dbPatch('articles', article.id, {
        manual_status: 'published',
        manual_posts: JSON.stringify(all),
        ...(article.published_at ? {} : { published_at: at }),
        updated_at: new Date().toISOString(),
      })
      await onSaved()
      toast(tr('manual_pub.saved'))
      onClose()
    } catch (e) { toast((e as Error).message, 'error') }
    finally { setSaving(false) }
  }
  const chip = (on: boolean) => cx('inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-sm transition-colors', on ? 'border-primary/50 bg-primary/10 text-primary-text' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground')
  const labelOf = (k: string) => (k === 'other' ? other.trim() || tr('manual_pub.other') : platformOf({ platform: k }).label)
  return <Dialog open={open} onClose={onClose} width={520} title={markPublished ? tr('manual_pub.mark_title') : tr('manual_pub.add_title')} footer={<>
    <Button variant="outline" onClick={onClose}>{tr('common.cancel')}</Button>
    <Button onClick={() => void save()} disabled={!canSave || saving}>{saving && <Loader className="animate-spin" />}{markPublished && !keys.length ? tr('manual_pub.mark_only') : tr('manual_pub.save')}</Button>
  </>}>
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted-foreground">{tr('manual_pub.hint')}</p>
      <Field label={tr('manual_pub.platforms_label')} group>
        <div className="flex flex-wrap gap-1.5">
          {platforms.map((p) => {
            const on = picked.includes(p.key)
            const Icon = p.icon
            return <button key={p.key} type="button" aria-pressed={on} onClick={() => toggle(p.key)} className={chip(on)}>{on ? <Check className="size-3.5" /> : <Icon size={14} />}{p.label}</button>
          })}
          <button type="button" aria-pressed={picked.includes('other')} onClick={() => toggle('other')} className={chip(picked.includes('other'))}>{picked.includes('other') ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}{tr('manual_pub.other')}</button>
        </div>
        {picked.includes('other') && <input autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder={tr('manual_pub.other_ph')} className={cx(inputCls, 'mt-2')} />}
      </Field>
      {keys.length > 0 && <Field label={tr('manual_pub.links_label')} hint={tr('manual_pub.links_hint')} group>
        <div className="space-y-2">
          {keys.map((k) => <label key={k} className="flex items-center gap-2">
            <span className="w-20 shrink-0 truncate text-sm text-muted-foreground">{labelOf(k)}</span>
            <input type="url" value={urls[k] ?? ''} onChange={(e) => setUrls((u) => ({ ...u, [k]: e.target.value }))} placeholder="https://" className={cx(inputCls, 'min-w-0 flex-1')} />
          </label>)}
        </div>
      </Field>}
      <Field label={tr('manual_pub.date_label')}>
        <input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} className={cx(inputCls, 'w-44')} />
      </Field>
    </div>
  </Dialog>
}

/** 发布记录里「手动登记」的那几条：平台、日期、链接，能删；底下能再登记一个平台 */
// onAdd 不传就自己开登记弹窗；compact 是窄栏（已发布页右边的发布记录）里用的
export function ManualRecords({ article, focus, onChanged, onAdd, compact = false }: { article: Article; focus?: string; onChanged: () => void | Promise<void>; onAdd?: () => void; compact?: boolean }) {
  const list = parseManualPosts(article.manual_posts).sort((x, y) => String(y.published_at).localeCompare(String(x.published_at)))
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState('')
  const [adding, setAdding] = useState(false)
  if (!list.length) return null
  const remove = async (id: string) => {
    if (confirm !== id) { setConfirm(id); return }
    setBusy(id)
    try {
      await dbPatch('articles', article.id, { manual_posts: JSON.stringify(parseManualPosts(article.manual_posts).filter((x) => x.id !== id)), updated_at: new Date().toISOString() })
      await onChanged()
    } catch (e) { toast((e as Error).message, 'error') }
    finally { setBusy(''); setConfirm('') }
  }
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{tr('manual_pub.records_title')}</span>
      <Button size="sm" variant="ghost" feedback={false} onClick={onAdd ?? (() => setAdding(true))}><Plus />{tr('manual_pub.add')}</Button>
    </div>
    {!onAdd && <ManualPublishDialog open={adding} article={article} onClose={() => setAdding(false)} onSaved={onChanged} />}
    <div className={cx('rounded-lg border border-border', compact && 'bg-background text-xs')}>
      {list.map((p) => {
        const { label, icon: Icon } = platformOf(p)
        return <div key={p.id} id={`pub-manual-${p.id}`} className={cx('flex min-w-0 items-center gap-3 border-b border-border px-3 py-3 first:rounded-t-lg last:rounded-b-lg last:border-b-0', focus === `manual-${p.id}` && 'bg-primary/5')}>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Icon size={14} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{label}</span>
            <span className="block truncate text-xs text-muted-foreground">{tr('manual_pub.by_hand')} · {fmtTime(p.published_at)}</span>
          </span>
          {p.url && <PlatformLink href={p.url} className="inline-flex shrink-0 items-center gap-1 text-xs text-primary-text">{tr('content.view_live')}<ArrowUpRight className="size-3" /></PlatformLink>}
          <button type="button" disabled={!!busy} onClick={() => void remove(p.id)} onBlur={() => setConfirm('')} aria-label={tr('manual_pub.remove')} title={tr('manual_pub.remove')}
            className={cx('inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs', confirm === p.id ? 'bg-destructive font-medium text-white' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
            {busy === p.id ? <Loader className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}{confirm === p.id && tr('common.confirm_delete')}
          </button>
        </div>
      })}
    </div>
  </div>
}
