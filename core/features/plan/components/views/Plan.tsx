import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, Sparkles } from 'lucide-react'
import { TaskButton, TaskLaunchButton, TaskRequirements, useTask } from '../Task'
import RunButton from '../RunButton'
import Select from '../Select'
import { Button, Dialog, Notice, PageHeader, Panel, Skeleton } from '../ui'
import { openChat, openShuttleSettings, runLocal, listSchedules } from '../../lib/shuttle'
import { tr } from '../../lib/i18n'
import type { Ctx } from './types'
export type PlanTab = {value:string;label:string;render:()=>ReactNode}
const t=(key:string,args?:Record<string,any>)=>tr('growth_plan.'+key,args)
const fmt=(n:any)=>n==null?'—':Math.round(n).toLocaleString()
export function WeeklyDraftSettings(){
  const [model,setModel]=useState<any>(null),[enabled,setEnabled]=useState(false)
  useEffect(()=>{runLocal('weekly.model',{}).then(setModel).catch(()=>{});listSchedules().then(rows=>setEnabled(rows.some(r=>r.id==='weekly-draft'&&!r.disabled))).catch(()=>{})},[])
  return <div className="rounded-lg border bg-muted/20 p-4 text-sm space-y-2"><div className="font-medium">{t(enabled?'draft_on':'draft_off')}</div><p className="text-muted-foreground">{t('draft_cost',{model:model?.name||model?.model||t('model_unknown')})}</p>{model?.ready===false&&<Notice>{model.error}</Notice>}<Button size="sm" variant="outline" onClick={()=>openShuttleSettings('schedules')}>{t('draft_settings')} <ArrowRight/></Button></div>
}
export default function PlanView({ctx,params={},setParam,tabs=[]}:{ctx:Ctx;params?:Record<string,string>;setParam?:(k:string,v:string)=>void;tabs?:PlanTab[]}){
  const [data,setData]=useState<any>(null),[error,setError]=useState(''),[details,setDetails]=useState(false),[expanded,setExpanded]=useState(false),[batch,setBatch]=useState<any>(null),[selected,setSelected]=useState<string[]>([]),[changes,setChanges]=useState<any[]>([])
  const load=useCallback(()=>{Promise.all([runLocal<any>('plan.get',{}),runLocal<any>('growth.board',{}),runLocal<any>('batch.history',{})]).then(([p,b,h])=>{setData({...p,board:b});setChanges(h.items);setError('')}).catch(e=>setError(e.message))},[])
  useEffect(load,[ctx.rev,load])
  const task=useTask('batch-improve')
  const p=data?.plan,b=data?.board,metric=data?.progress?.find((m:any)=>m.metric==='clicks_28d')||data?.progress?.[0]
  const action=async(fn:string,input:any)=>{try{await runLocal(fn,input);load()}catch(e:any){setError(e.message)}}
  const draft=(label:string)=><TaskLaunchButton task="draft-plan" onFinished={load} title={tr('plan.draft_title')} desc={t('goal_only')} reqTitle={tr('plan.req_title')} reqHint={tr('plan.req_hint')} startLabel={tr('plan.draft_start')} icon={Sparkles}>{label}</TaskLaunchButton>
  const startContent=async(item:any,format:string)=>{try{const r:any=await runLocal('growth.toContent',{id:item.id,format});load();if(format==='article')ctx.go('website-content',{topic:r.id})}catch(e:any){setError(e.message)}}
  const itemAction=(item:any)=>{
    if(item.status==='waiting')return <span className="text-sm text-muted-foreground">{t('waiting')}</span>
    if(item.status==='done')return <span className="text-sm text-green-600">{t('done')}</span>
    if(item.kind==='new_content'&&item.recommendation==='article'&&item.topic_id)return <Button size="sm" onClick={()=>ctx.go('website-content',{topic:item.topic_id})}>{t('open_article')}</Button>
    if(item.kind==='new_content'&&item.recommendation==='landing'&&item.landing_id)return <TaskButton task="landing-page" input={{id:item.landing_id,growth_item_id:item.id}} match={r=>r.input?.id===item.landing_id} onFinished={load}>{t('open_landing')}</TaskButton>
    const draftBatch=b.batches.find((r:any)=>r.id===item.batch_id&&r.status!=='live')
    if(draftBatch)return <Button size="sm" onClick={()=>{setBatch(draftBatch);setSelected(draftBatch.selected_ids)}}>{t('review_draft')}</Button>
    if(item.chat_id)return <Button size="sm" variant="outline" onClick={()=>openChat(item.chat_id)}>{tr('plan.continue_chat')}</Button>
    // AI 说错品牌：纠正在 AI 搜索推荐页上做（改官网、等下一轮、判断改口），这里直接带过去并定位到这个问题
    if(item.kind==='brand')return <Button size="sm" onClick={()=>ctx.go('geo',{channel:item.channel_id,q:(item.question_ids||[])[0]||''})}>{t('open_corrections')}</Button>
    if(item.kind==='legacy'&&item.action){const a=item.action;return a.kind==='go'?<Button size="sm" onClick={()=>ctx.go(a.view,a.params)}>{t('start')}</Button>:<TaskButton task={a.task} input={{...a.input,growth_item_id:item.id}} onFinished={load}>{t('start')}</TaskButton>}
    return <TaskButton task="batch-improve" input={{ids:b.items.filter((r:any)=>r.kind===item.kind&&['pending','doing'].includes(r.status)&&!r.batch_id).map((r:any)=>r.id)}} onFinished={load}>{t('start')}</TaskButton>
  }
  return <div className="space-y-5">
    <PageHeader title={tr('plan.title')} desc={t('subtitle')}/>
    {error&&<Notice tone="error">{error}</Notice>}
    {!data?<Skeleton className="h-64"/>:<>
      <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-background p-5">
        <div className="min-w-0 flex-1"><div className="font-semibold">{p?`${t('goal')}: ${metric?`${metric.label} ${fmt(metric.baseline)} → ${fmt(metric.target)}`:p.summary}`:t('no_goal')}</div>{p&&<div className="mt-2 h-1.5 max-w-sm rounded bg-muted"><div className="h-full rounded bg-primary" style={{width:`${metric?.pct??0}%`}}/></div>}</div>
        {metric&&<span className="text-sm text-muted-foreground">{t('current')} {fmt(metric.current)}</span>}
        {p?<Button variant="ghost" onClick={()=>setDetails(true)}>{t('details')} →</Button>:draft(t('set_goal'))}
      </section>
      <section className="overflow-hidden rounded-xl border bg-background">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5"><div><h2 className="font-semibold">{t('this_week')}（{b.total}）</h2><p className="mt-1 text-xs text-muted-foreground">{b.week} · {t('weekly_hint',{done:b.done,total:b.total})}</p></div><RunButton fn="growth.rebuild" input={{}} onDone={load} variant="outline" size="sm">{t('recalculate')}</RunButton></div>
        {!b.items.length&&<p className="p-6 text-sm text-muted-foreground">{t('empty')}</p>}
        {b.items.map((item:any,i:number)=><div key={item.id} className={`flex items-start gap-4 border-b last:border-0 p-5 ${item.critical?'bg-amber-50/50 border-l-2 border-l-amber-500':''}`}><span className="mt-1 text-xs text-muted-foreground">{['done','waiting'].includes(item.status)?'✓':i+1}</span><div className="min-w-0 flex-1"><h3 className="font-medium break-words">{item.title}</h3><p className="mt-1 text-sm text-muted-foreground break-words">{item.retry_note||item.why}</p>{item.critical?<p className="mt-2 text-xs text-amber-700">{t('critical')}</p>:<><p className="mt-2 text-xs text-muted-foreground">{item.estimated_clicks==null?t('unknown'):t('estimate',{n:fmt(item.estimated_clicks)})}</p>{item.formula&&<p className="mt-1 text-xs text-muted-foreground">{item.formula}</p>}</>}
          {!!item.evidence?.length&&<details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">{t('evidence',{n:item.evidence.length})}</summary><ul className="mt-2 space-y-1">{item.evidence.map((e:any,n:number)=><li key={n}>{e.label||e.id}</li>)}</ul></details>}
        </div><div className="shrink-0">{itemAction(item)}</div></div>)}
      </section>
      <WeeklyDraftSettings/>
      <section className="rounded-xl border bg-background overflow-hidden"><div className="flex justify-between border-b p-5"><h2 className="font-semibold">{t('backlog')}（{b.backlog.length}）</h2><span className="text-xs text-muted-foreground">{t('backlog_hint')}</span></div>{b.backlog.slice(0,expanded?undefined:4).map((item:any)=><div key={item.id} className="flex items-start gap-3 border-b p-4"><div className="min-w-0 flex-1"><div className="text-sm font-medium break-words">{item.title}</div><p className="mt-1 text-xs text-muted-foreground">{item.retry_note||item.why}</p></div><Button size="sm" variant="outline" onClick={()=>action('growth.add',{id:item.id})}>{t('add')}</Button><Button size="sm" variant="ghost" onClick={()=>action('growth.mark',{id:item.id,status:'dismissed'})}>{t('dismiss')}</Button></div>)}{b.backlog.length>4&&<Button variant="ghost" onClick={()=>setExpanded(!expanded)}>{t(expanded?'less':'more')}</Button>}</section>
      <details open={params.tab==='results'} className="rounded-xl border bg-background p-5"><summary className="cursor-pointer font-semibold">{t('results')}（{changes.length}）</summary><div className="mt-4 space-y-4">{changes.map(c=><div key={c.id} className="border-t pt-3 text-sm"><div>{c.title}</div><p className="text-muted-foreground">{c.status==='waiting'?`${t('waiting')} · ${c.review_at?.slice(0,10)}`:c.summary}</p>{c.discovery&&<p className="text-xs text-muted-foreground">{c.discovery.summary}</p>}</div>)}<p className="text-xs text-muted-foreground">{t('estimate_note')}</p></div></details>
      {tabs.filter(t=>t.value!=='growth').map(tab=><details key={tab.value} open={params.tab===tab.value} className="rounded-xl border bg-background p-5"><summary className="cursor-pointer font-medium">{tab.label}</summary>{params.tab===tab.value?tab.render():<Button variant="ghost" onClick={()=>setParam?.('tab',tab.value)}>{t('open')}</Button>}</details>)}
    </>}
    <Dialog open={details} onClose={()=>setDetails(false)} title={t('details')} width={860}>
      {p&&<div className="space-y-5"><p>{p.summary}</p><Select value={p.focus||'site'} title={t('focus')} options={['site','content','conversion'].map(value=>({value,label:t('focus_'+value)}))} onChange={v=>action('plan.setFocus',{focus:v})}/><div className="flex flex-wrap gap-2">{p.options?.map((o:any)=><Button key={o.level} variant={p.level===o.level?'default':'outline'} onClick={()=>action(p.status==='draft'?'plan.activate':'plan.setLevel',{level:o.level})}>{tr('plan.level_'+o.level)}</Button>)}</div><div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{data?.progress?.map((m:any)=><tr key={m.metric} className="border-b"><td className="py-3">{m.label}</td><td>{fmt(m.baseline)} → {fmt(m.current)} / {fmt(m.target)}</td><td>{m.pct==null?'—':`${m.pct}%`}</td></tr>)}</tbody></table></div>{p.phases?.map((phase:any)=><p key={phase.phase} className="text-sm">{phase.title}：{phase.focus}</p>)}{p.checkpoints?.map((c:any)=><div key={c.day}><b>Day {c.day}</b><p>{c.summary}</p>{c.chat_id&&<Button size="sm" variant="ghost" onClick={()=>openChat(c.chat_id)}>{tr('plan.continue_chat')}</Button>}</div>)}<p className="text-xs text-muted-foreground">{t('checkpoint_auto')}</p><div className="flex gap-2">{p.chat_id&&<Button variant="outline" onClick={()=>openChat(p.chat_id)}>{tr('plan.continue_chat')}</Button>}{draft(t('reset_goal'))}</div></div>}
    </Dialog>
    <Dialog open={!!batch} onClose={()=>setBatch(null)} title={t('review_draft')} width={1100} footer={batch?.kind==='new_content'?<div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{t('content_choice')}</p><Button variant="outline" onClick={()=>openChat(batch.chat_id)}>{tr('plan.continue_chat')}</Button></div>:<div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">{batch?.preview_url?t('preview_first'):t('preview_pending')}</p><Button disabled={!selected.length} onClick={async()=>{try{const r:any=await runLocal('batch.select',{id:batch.id,ids:selected});openChat(r.chat_id);setBatch(null);load()}catch(e:any){setError(e.message)}}}>{batch?.preview_url?t('continue_preview',{n:selected.length}):t('continue_make_preview',{n:selected.length})}</Button></div>}>
      {batch&&<div className="space-y-4"><p className="text-sm">{batch.summary}</p>{batch.kind!=='new_content'&&(batch.preview_url?<a href={batch.preview_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary-text hover:bg-primary/10">{t('preview_link')} ↗</a>:<Button size="sm" variant="outline" onClick={()=>openChat(batch.chat_id)}>{tr('plan.continue_chat')}</Button>)}<div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm"><thead><tr>{['select','before','after','reason'].map(k=><th className="p-3 text-left" key={k}>{t(k)}</th>)}</tr></thead><tbody>{batch.rows.map((r:any)=><tr key={r.id} className="border-t align-top"><td className="p-3"><input type="checkbox" aria-label={t('select')} checked={selected.includes(r.id)} onChange={e=>setSelected(s=>e.target.checked?[...s,r.id]:s.filter(id=>id!==r.id))}/></td><td className="p-3 whitespace-pre-wrap">{r.before}</td><td className="p-3 whitespace-pre-wrap text-primary-text">{r.after}</td><td className="p-3 whitespace-pre-wrap">{r.reason}</td></tr>)}</tbody></table></div>
      {b?.items.filter((i:any)=>i.batch_id===batch.id&&i.kind==='new_content').map((item:any)=><div className="flex flex-wrap gap-2 border-t pt-3" key={item.id}><span className="w-full text-sm">{item.title} · {t('recommendation')}: {item.recommendation?t(item.recommendation):'—'}</span><Button size="sm" variant="outline" onClick={()=>startContent(item,'article')}>{t('article')}</Button><TaskButton task="landing-page" beforeRun={async()=>{const r:any=await runLocal('growth.toContent',{id:item.id,format:'landing'});return r.input}} onFinished={load}>{t('landing')}</TaskButton></div>)}
      <TaskRequirements task={task.task} onSaved={task.setTask} title={t('requirements')} hint={t('preview_first')}/></div>}
    </Dialog>
  </div>
}
export function PlanCard({ctx}:{ctx:Ctx}){
  const [board,setBoard]=useState<any>(null)
  useEffect(()=>{runLocal('growth.board',{}).then(setBoard).catch(()=>{})},[ctx.rev])
  return <button type="button" onClick={()=>ctx.go('plan')} className="flex w-full items-center justify-between rounded-xl border bg-background p-4 text-sm hover:bg-muted/30"><span>{t('this_week')} {board?`${board.done}/${board.total}`:'—'}</span><ArrowRight className="h-4 w-4"/></button>
}
