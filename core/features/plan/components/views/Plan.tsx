import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Sparkles } from 'lucide-react'
import { TaskButton, TaskLaunchButton, TaskRequirements, useTask } from '../Task'
import RunButton from '../RunButton'
import Select from '../Select'
import { Button, Dialog, Notice, PageHeader, Panel, Skeleton } from '../ui'
import { dbList, getTask, openChat, openShuttleSettings, runLocal, listSchedules, sendToChat, toggleSchedule, type Schedule } from '../../lib/shuttle'
import { tr } from '../../lib/i18n'
import type { Ctx } from './types'
import { AllDone, Candidates, GoalCard, NeedCard, Results, Section, Timeline, TodoList, lineOf } from '../WeekBoard'
export type PlanTab = {value:string;label:string;render:()=>ReactNode}
const t=(key:string,args?:Record<string,any>)=>tr('growth_plan.'+key,args)
const fmt=(n:any)=>n==null?'—':Math.round(n).toLocaleString()
export function WeeklyDraftSettings(){
  const [model,setModel]=useState<any>(null),[enabled,setEnabled]=useState(false)
  useEffect(()=>{runLocal('weekly.model',{}).then(setModel).catch(()=>{});listSchedules().then(rows=>setEnabled(rows.some(r=>r.id==='weekly-draft'&&!r.disabled))).catch(()=>{})},[])
  return <div className="rounded-lg border bg-muted/20 p-4 text-sm space-y-2"><div className="font-medium">{t(enabled?'draft_on':'draft_off')}</div><p className="text-muted-foreground">{t('draft_cost',{model:model?.name||model?.model||t('model_unknown')})}</p>{model?.ready===false&&<Notice>{model.error}</Notice>}<Button size="sm" variant="outline" onClick={()=>openShuttleSettings('schedules')}>{t('draft_settings')} <ArrowRight/></Button></div>
}
export default function PlanView({ctx,params={},setParam,tabs=[]}:{ctx:Ctx;params?:Record<string,string>;setParam?:(k:string,v:string)=>void;tabs?:PlanTab[]}){
  const [data,setData]=useState<any>(null),[error,setError]=useState(''),[details,setDetails]=useState(false),[candOpen,setCandOpen]=useState(params.tab==='candidates'),[batch,setBatch]=useState<any>(null),[selected,setSelected]=useState<string[]>([]),[changes,setChanges]=useState<any[]>([]),[corrections,setCorrections]=useState<any[]>([]),[series,setSeries]=useState<number[]>([])
  const load=useCallback(()=>{
    Promise.all([runLocal<any>('plan.get',{}),runLocal<any>('growth.board',{}),runLocal<any>('batch.history',{})]).then(([p,b,h])=>{setData({...p,board:b});setChanges(h.items);setError('')}).catch(e=>setError(e.message))
    runLocal<any>('geo.corrections',{}).then(r=>setCorrections(r.items||[])).catch(()=>setCorrections([]))
    // 目标卡的趋势线：每周一个点，近 28 天点击（各网站按天加起来，最近 12 周）
    dbList('search_daily').then((rows:any[])=>{const by=new Map<string,number>();for(const r of rows)by.set(r.date,(by.get(r.date)||0)+(Number(r.clicks)||0));const days=[...by.keys()].sort();if(days.length<35)return setSeries([]);const pts:number[]=[];for(let end=days.length-1;end>=27&&pts.length<12;end-=7){let s=0;for(let i=end-27;i<=end;i++)s+=by.get(days[i])||0;pts.unshift(s)}setSeries(pts)}).catch(()=>setSeries([]))
  },[])
  useEffect(load,[ctx.rev,load])
  const task=useTask('batch-improve',load)
  const landingTask=useTask('landing-page',load)
  const weeklyTask=useTask('weekly-draft',load)
  const checking=useRef(false)
  const [busy,setBusy]=useState(''),[report,setReport]=useState('')
  const sync=useCallback(async(id?:string)=>{
    if(checking.current)return
    checking.current=true
    setBusy(id||'*')
    if(id)setReport('')
    try{
      const r=await runLocal<any>('batch.syncLive',id?{id}:{})
      if(id)setReport([t('verified',{n:r.verified}),r.pending&&t('pending_check',{n:r.pending}),r.missing&&t('no_evidence',{n:r.missing}),r.failed&&t('check_failed',{n:r.failed})].filter(Boolean).join(' · '))
      load()
    }catch(e:any){setError(e.message)}
    finally{checking.current=false;setBusy('')}
  },[load])
  const pendingPreviews=data?.board?.batches?.filter((x:any)=>x.status==='preview').map((x:any)=>x.id).join(',')
  useEffect(()=>{
    if(!pendingPreviews)return
    const check=()=>{if(!document.hidden)void sync()}
    check()
    window.addEventListener('focus',check)
    document.addEventListener('visibilitychange',check)
    const timer=window.setInterval(()=>{if(!document.hidden)load()},60000)
    return ()=>{window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);window.clearInterval(timer)}
  },[pendingPreviews,sync,load])
  const launching=useRef(false)
  const [launchKey,setLaunchKey]=useState('')
  const startBatch=async(ids:string[],key:string)=>{
    if(launching.current)return
    launching.current=true
    setLaunchKey(key)
    try{
      const latest=await getTask('batch-improve')
      task.setTask(latest)
      const available=ids.filter(id=>!latest.running.some(r=>r.input?.ids?.includes(id)))
      if(!available.length)return
      const chat=await task.run({ids:available})
      if(chat)openChat(chat)
    }catch(e:any){setError(e.message)}
    finally{launching.current=false;setLaunchKey('')}
  }
  const launch=(ids:string[],key:string,label:string)=><Button feedback={false} size="sm" variant={key==='all'?'default':'outline'} disabled={!task.shuttle||!!launchKey} onClick={()=>startBatch(ids,key)}>{launchKey===key?tr('task.running'):label}</Button>
  const runFor=(i:any)=>task.task?.running.find(r=>r.input?.ids?.includes(i.id)||r.chat_id===i.chat_id)||
    landingTask.task?.running.find(r=>r.input?.growth_item_id===i.id||(i.landing_id&&r.input?.id===i.landing_id))||
    weeklyTask.task?.running.find(r=>r.chat_id===i.chat_id)
  const failureFor=(i:any)=>[task.task?.last,landingTask.task?.last,weeklyTask.task?.last].find(r=>r&&!r.ok&&(r.input?.ids?.includes(i.id)||r.input?.growth_item_id===i.id||r.chat_id===i.chat_id))

  const p=data?.plan,b=data?.board,metric=data?.progress?.find((m:any)=>m.metric==='clicks_28d')||data?.progress?.[0]
  const action=async(fn:string,input:any)=>{try{await runLocal(fn,input);load()}catch(e:any){setError(e.message)}}
  const draft=(label:string)=><TaskLaunchButton task="draft-plan" onFinished={load} title={tr('plan.draft_title')} desc={t('goal_only')} reqTitle={tr('plan.req_title')} reqHint={tr('plan.req_hint')} startLabel={tr('plan.draft_start')} icon={Sparkles}>{label}</TaskLaunchButton>
  const startContent=async(item:any,format:string)=>{try{const r:any=await runLocal('growth.toContent',{id:item.id,format});load();if(format==='article')ctx.go('website-content',{topic:r.id})}catch(e:any){setError(e.message)}}
  // 打开审草稿：之前勾过就按之前的，没勾过默认全选（预览里本来就是整批改动，最常见是全部发布）
  const openBatch=(x:any)=>{const open=(x.rows||[]).map((r:any)=>r.id).filter((id:string)=>b.items.some((i:any)=>i.id===id&&i.batch_id===x.id&&i.status==='doing'));const prev=(x.selected_ids||[]).filter((id:string)=>open.includes(id));setBatch(x);setSelected(prev.length?prev:open)}
  // 点「发布选中的」：存勾选，把确认以用户的身份发进做这批的原对话，助手马上撤回没勾的、发布、核对上线；没预览的先让它推预览
  const [sending,setSending]=useState(false)
  const publish=async()=>{
    if(!batch||sending)return
    setSending(true)
    try{
      const r:any=await runLocal('batch.select',{id:batch.id,ids:remainingIds})
      const list=(a:string[])=>a.map(x=>'「'+x+'」').join('、')
      const text=r.previewed?t('publish_msg',{n:r.selected,items:list(r.chosen)})+(r.skipped.length?t('publish_msg_skip',{m:r.skipped.length,items:list(r.skipped)}):''):t('preview_msg',{n:r.selected,items:list(r.chosen)})
      await sendToChat(r.chat_id,text)
      setBatch(null);load()
    }catch(e:any){setError(e.message)}
    finally{setSending(false)}
  }
  const itemAction=(item:any)=>{
    const run=runFor(item)||failureFor(item)
    if(run)return <Button size="sm" variant="outline" onClick={()=>openChat(run.chat_id)}>{t('see_process')}</Button>
    // 已经建了文章选题 / 落地页的内容事项：在那边写，不回头审「草稿」（新内容的草稿只是一段简报）
    if(item.kind==='new_content'&&item.topic_id&&item.recommendation!=='landing')return <Button size="sm" variant="outline" onClick={()=>ctx.go('website-content',{topic:item.topic_id})}>{t('open_article')}</Button>
    if(item.kind==='new_content'&&item.recommendation==='landing'&&item.landing_id)return <TaskButton task="landing-page" input={{id:item.landing_id,growth_item_id:item.id}} match={r=>r.input?.id===item.landing_id} onFinished={load} variant="outline">{t('open_landing')}</TaskButton>
    const draftBatch=b.batches.find((r:any)=>r.id===item.batch_id&&r.status!=='live')
    if(draftBatch)return <Button size="sm" variant="outline" onClick={()=>openBatch(draftBatch)}>{t('review_draft')}</Button>
    if(item.chat_id)return <Button size="sm" variant="ghost" onClick={()=>openChat(item.chat_id)}>{t('see_process')}</Button>
    // AI 说错品牌：纠正在 AI 搜索推荐页上做（改官网、等下一轮、判断改口），这里直接带过去并定位到这个问题
    if(item.kind==='brand')return <Button size="sm" variant="outline" onClick={()=>ctx.go('geo',{channel:item.channel_id,q:(item.question_ids||[])[0]||''})}>{t('open_corrections')}</Button>
    if(item.kind==='legacy'&&item.action){const a=item.action;return a.kind==='go'?<Button size="sm" variant="outline" onClick={()=>ctx.go(a.view,a.params)}>{t('start')}</Button>:<TaskButton task={a.task} match={r=>r.input?.growth_item_id===item.id} input={{...a.input,growth_item_id:item.id}} onFinished={load} variant="outline">{t('start')}</TaskButton>}
    return launch([item.id],item.id,t('start'))
  }
  if(!data)return <div className="space-y-5"><PageHeader title={tr('plan.title')} desc={t('subtitle')}/>{error?<Notice tone="error">{error}</Notice>:<Skeleton className="h-64"/>}</div>

  // ---- 按「谁该动手」分 ----
  const live=(i:any)=>['waiting','done'].includes(i.status)
  const active=(i:any)=>!live(i)&&i.status!=='dismissed'&&!!runFor(i)
  const previews=b.batches.filter((x:any)=>x.status==='preview'&&x.preview_url&&b.items.some((i:any)=>i.batch_id===x.id&&!live(i)&&!active(i)&&i.status!=='dismissed'))
  const choose=b.items.filter((i:any)=>!active(i)&&!failureFor(i)&&i.kind==='new_content'&&i.status==='pending'&&!i.topic_id&&!i.landing_id&&!i.batch_id)
  const judge=corrections.filter((c:any)=>c.awaiting)
  const needIds=new Set([...b.items.filter((i:any)=>!live(i)&&!active(i)&&previews.some((x:any)=>x.id===i.batch_id)).map((i:any)=>i.id),...choose.map((i:any)=>i.id)])
  const todo=b.items.filter((i:any)=>!active(i)&&!failureFor(i)&&i.status==='pending'&&!i.batch_id&&!i.chat_id&&!needIds.has(i.id)).sort((a:any,c:any)=>Number(!!c.critical)-Number(!!a.critical))
  const batchable=todo.filter((i:any)=>!['brand','legacy','new_content'].includes(i.kind))
  const changeOf=(i:any)=>changes.find((c:any)=>c.growth_item_id===i.id||c.id===i.change_id)
  const md=(s?:string)=>String(s||'').slice(5,10)
  const doing=b.items.filter((i:any)=>!needIds.has(i.id)&&!todo.includes(i)&&i.status!=='dismissed').map((i:any)=>{
    const {title}=lineOf(i),c=changeOf(i),draftB=b.batches.find((x:any)=>x.id===i.batch_id&&x.status!=='live')
    if(live(i))return {id:i.id,live:true,stage:i.status==='done'?t('stage_done'):t('stage_waiting'),title,when:c?t('live_when',{live:md(c.live_at),review:md(c.review_at)}):'',action:undefined}
    return {id:i.id,live:false,active:active(i),stage:active(i)?t('stage_working'):failureFor(i)?t('run_failed'):i.kind==='new_content'&&i.landing_id&&i.recommendation==='landing'?t('making_landing'):i.kind==='new_content'&&i.topic_id?t('writing_in_content'):draftB?t('stage_draft'):i.topic_id?t('writing_in_content'):i.landing_id?t('making_landing'):t('stage_working'),title,when:'',action:itemAction(i)}
  })
  const working=doing.filter((r:any)=>r.active)
  const watching=doing.filter((r:any)=>r.live)
  const review=doing.filter((r:any)=>!r.active&&!r.live)
  const needCount=previews.length+choose.length+judge.length+review.length
  const openRows=batch?.rows.filter((r:any)=>b.items.some((i:any)=>i.id===r.id&&i.batch_id===batch.id&&!live(i)&&i.status!=='dismissed'))||[]
  const remainingIds=selected.filter(id=>openRows.some((r:any)=>r.id===id))
  const allDone=b.total>0&&!previews.length&&!choose.length&&!judge.length&&!todo.length&&doing.every((r:any)=>r.live)
  const firstResult=doing.length?b.items.filter(live).map((i:any)=>changeOf(i)?.review_at).filter(Boolean).sort()[0]:''
  const day=data.position?.day
  const startMs=p?.start_date?Date.parse(p.start_date):NaN
  const cpDate=(d:number)=>Number.isFinite(startMs)?new Date(startMs+(d-1)*86400000).toISOString().slice(5,10):''
  const nextCp=[30,60,90].find(d=>!p?.checkpoints?.some((c:any)=>c.day===d))
  const more=<RunButton fn="growth.more" input={{n:3}} onDone={load}>{t('more3')}</RunButton>
  const publishing=(x:any)=>!!x.publish_requested_at&&Date.now()-Date.parse(x.publish_requested_at)<30*60000
  const titlesOf=(x:any)=>b.items.filter((i:any)=>i.batch_id===x.id&&!live(i)&&!active(i)&&i.status!=='dismissed').map((i:any)=>lineOf(i).title.replace(/^[^：:]+[：:]/,'')).join('、')

  return <div className="space-y-6">
    <PageHeader title={tr('plan.title')} desc={`${t('subtitle')} · ${t('week_of',{week:b.week})}`}/>
    {error&&<Notice tone="error">{error}</Notice>}
    <GoalCard metric={metric} plan={p&&{...p,next_checkpoint:nextCp&&cpDate(nextCp)}} day={day} series={series} onDetails={()=>setDetails(true)} empty={draft(t('set_goal'))}/>

    {task.error&&<Notice tone="error">{task.error}</Notice>}
    {report&&<p role="status" className="text-sm text-muted-foreground">{report}</p>}
    {needCount>0&&<Section title={t('need_you')} sub={t('need_you_sub',{n:needCount})}>
      {previews.map((x:any)=>{const preview=<a href={x.preview_url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center justify-center rounded-lg border bg-background px-3 text-sm">{t('open_preview')} ↗</a>
        return publishing(x)?<NeedCard key={x.id} icon="eye" verb={t('verb_publishing')} what={`${t('kind_short_'+x.kind)}：${titlesOf(x)}`} why={t('publishing_why')} actions={<>{preview}<Button size="sm" variant="outline" onClick={()=>openChat(x.chat_id)}>{t('see_process')}</Button><Button variant="ghost" size="sm" disabled={!!busy} onClick={()=>sync(x.id)}>{t(busy===x.id?'checking':'check_live')}</Button></>}/>
          :<NeedCard key={x.id} icon="eye" verb={t('verb_preview')} what={`${t('kind_short_'+x.kind)}：${titlesOf(x)}`} why={String(x.summary||'').slice(0,160)} actions={<>{preview}<Button size="sm" onClick={()=>openBatch(x)}>{t('confirm_publish')}</Button></>}/>})}
      {review.length>0&&<Timeline rows={review}/> }
      {choose.map((i:any)=>{const rec=i.recommendation==='article'||i.recommendation==='landing'?i.recommendation:'';const landing=<TaskButton task="landing-page" match={r=>r.input?.growth_item_id===i.id} beforeRun={async()=>{const r:any=await runLocal('growth.toContent',{id:i.id,format:'landing'});return r.input}} onFinished={load} variant={rec==='landing'?'default':'outline'}>{t('landing')}{rec==='landing'?t('recommended'):''}</TaskButton>;const article=<Button size="sm" variant={rec==='article'?'default':'outline'} onClick={()=>startContent(i,'article')}>{t('article')}{rec==='article'?t('recommended'):''}</Button>
        return <NeedCard key={i.id} icon="pen" verb={t('verb_choose')} what={i.title} why={(i.evidence||[]).map((e:any)=>e.label).filter(Boolean).slice(0,2).join(' · ')||i.why} actions={rec==='landing'?<>{landing}{article}</>:<>{article}{landing}</>}/>})}
      {judge.map((c:any)=><NeedCard key={c.id} icon="scale" verb={t('verb_judge')} what={`${c.engine} ·「${c.question}」`} why={t('judge_why',{report:c.report||'',fixed:md(c.site_fixed_at),now:md(c.recheck?.created_at)})} actions={<><Button size="sm" variant="outline" feedback={false} onClick={()=>ctx.go('geo',{channel:c.channel_id,q:c.question_id})}>{t('compare_answers')}</Button><div className="flex gap-2"><Button size="sm" variant="outline" className="flex-1" onClick={()=>action('geo.judge',{id:c.id,verdict:'corrected',result_id:c.recheck?.id})}>{t('corrected')}</Button><Button size="sm" variant="outline" className="flex-1" onClick={()=>action('geo.judge',{id:c.id,verdict:'still_wrong',result_id:c.recheck?.id})}>{t('still_wrong')}</Button></div></>}/>)}
    </Section>}

    {allDone?<AllDone n={b.total} first={md(firstResult)} onMore={more} onCandidates={()=>setCandOpen(true)}/>:todo.length>0?<Section title={t('to_assistant')} sub={t('to_assistant_sub',{n:todo.length})} right={batchable.length>0&&launch(batchable.map((i:any)=>i.id),'all',t('give_all',{n:batchable.length}))}>
      <p className="-mt-1 text-xs text-muted-foreground">{t('give_note')}</p>
      <TodoList items={todo} action={itemAction}/>
    </Section>:b.total===0?<div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-5 text-sm text-muted-foreground"><span className="flex-1">{t('empty')}</span>{more}</div>:null}

    {working.length>0&&<Section title={t('working')} sub={t('working_sub',{n:working.length})}><Timeline rows={working}/></Section>}
    {watching.length>0&&<Section title={t('watching')} sub={t('in_progress_sub',{n:watching.length})}><Timeline rows={watching}/></Section>}
    <Results changes={changes}/>
    <Candidates items={b.backlog} open={candOpen} setOpen={setCandOpen} onAdd={it=>action('growth.add',{id:it.id})} onDismiss={it=>action('growth.mark',{id:it.id,status:'dismissed'})}/>
    {tabs.filter(x=>x.value!=='growth').map(tab=><details key={tab.value} open={params.tab===tab.value} className="rounded-xl border bg-background p-5"><summary className="cursor-pointer font-medium">{tab.label}</summary>{params.tab===tab.value?tab.render():<Button variant="ghost" onClick={()=>setParam?.('tab',tab.value)}>{t('open')}</Button>}</details>)}

    <Dialog open={details} onClose={()=>setDetails(false)} title={t('d_title')} width={760}>{p&&<PlanDetails data={data} day={day} cpDate={cpDate} action={action} draft={draft}/>}</Dialog>
    <Dialog open={!!batch&&openRows.length>0} onClose={()=>setBatch(null)} title={t('review_draft')} width={1100} footer={batch?.kind==='new_content'?<div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{t('content_choice')}</p><Button variant="outline" onClick={()=>openChat(batch.chat_id)}>{tr('plan.continue_chat')}</Button></div>:<div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">{batch?.preview_url?t('publish_note',{m:openRows.length-remainingIds.length}):t('preview_pending')}</p><Button disabled={!remainingIds.length||sending} onClick={publish}>{sending?tr('task.running'):batch?.preview_url?t('publish_selected',{n:remainingIds.length}):t('continue_make_preview',{n:remainingIds.length})}</Button></div>}>
      {batch&&<div className="space-y-4"><p className="text-sm">{batch.summary}</p>{batch.kind!=='new_content'&&(batch.preview_url?<a href={batch.preview_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary-text hover:bg-primary/10">{t('preview_link')} ↗</a>:<Button size="sm" variant="outline" onClick={()=>openChat(batch.chat_id)}>{tr('plan.continue_chat')}</Button>)}<div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm"><thead><tr>{['select','before','after','reason'].map(k=><th className="p-3 text-left" key={k}>{t(k)}</th>)}</tr></thead><tbody>{openRows.map((r:any)=><tr key={r.id} className="border-t align-top"><td className="p-3"><input type="checkbox" aria-label={t('select')} checked={selected.includes(r.id)} onChange={e=>setSelected(s=>e.target.checked?[...s,r.id]:s.filter(id=>id!==r.id))}/></td><td className="p-3 whitespace-pre-wrap">{r.before}</td><td className="p-3 whitespace-pre-wrap text-primary-text">{r.after}</td><td className="p-3 whitespace-pre-wrap">{r.reason}</td></tr>)}</tbody></table></div>
      {b?.items.filter((i:any)=>i.batch_id===batch.id&&i.kind==='new_content').map((item:any)=><div className="flex flex-wrap gap-2 border-t pt-3" key={item.id}><span className="w-full text-sm">{item.title} · {t('recommendation')}: {item.recommendation?t(item.recommendation):'—'}</span><Button size="sm" variant="outline" onClick={()=>startContent(item,'article')}>{t('article')}</Button><TaskButton task="landing-page" match={r=>r.input?.growth_item_id===item.id} beforeRun={async()=>{const r:any=await runLocal('growth.toContent',{id:item.id,format:'landing'});return r.input}} onFinished={load}>{t('landing')}</TaskButton></div>)}
      <TaskRequirements task={task.task} onSaved={task.setTask} title={t('requirements')} hint={t('preview_first')}/></div>}
    </Dialog>
  </div>
}
/** 增长计划详情：90 天目标（换档、指标分三层带状态）、接下来先做什么、检查点时间线、每周自动的开关、重新定目标 */
function PlanDetails({data,day,cpDate,action,draft}:{data:any;day?:number;cpDate:(d:number)=>string;action:(fn:string,input:any)=>void;draft:(label:string)=>ReactNode}){
  const p=data.plan
  const [sched,setSched]=useState<Schedule[]>([]),[model,setModel]=useState<any>(null)
  useEffect(()=>{listSchedules().then(setSched).catch(()=>{});runLocal('weekly.model',{}).then(setModel).catch(()=>{})},[])
  const toggle=async(id:string,on:boolean)=>{try{setSched(await toggleSchedule(id,on))}catch{}}
  const d=Math.min(day||0,90)
  const status=(m:any)=>{
    if(m.current==null||m.target==null)return ['n','—']
    const b=m.baseline??0,down=m.better==='down',span=down?b-m.target:m.target-b,got=down?b-m.current:m.current-b
    if(down?m.current<=m.target:m.current>=m.target)return ['ok',t('st_reached')]
    const exp=span*d/90
    return got>=exp+span*0.1?['ok',t('st_ahead')]:got>=exp-span*0.1?['ok',t('st_on')]:['w',t('st_slow')]
  }
  const at30=(m:any)=>m.target==null?null:(m.baseline??0)+(m.target-(m.baseline??0))/3
  const pill={ok:'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',w:'bg-amber-500/10 text-amber-700 dark:text-amber-400',n:'bg-muted text-muted-foreground'} as Record<string,string>
  const auto=[['weekly.prepare','auto_prepare'],['weekly-draft','auto_draft'],['plan-checkpoint','auto_checkpoint']] as const
  const next=[30,60,90].find(x=>!p.checkpoints?.some((c:any)=>c.day===x))
  return <div className="space-y-6 text-sm">
    <p className="-mt-2 text-xs text-muted-foreground">{t('d_sub',{start:cpDate(1),day:day??'—'})}{p.stage_reason?` · ${p.stage_reason}`:''}</p>
    <section className="space-y-3"><h3 className="font-semibold">{t('d_goal')}</h3>
      {p.options?.length>0&&<div className="flex flex-wrap items-center gap-3"><div className="inline-flex gap-1 rounded-lg border p-1">{p.options.map((o:any)=><button key={o.level} type="button" onClick={()=>action(p.status==='draft'?'plan.activate':'plan.setLevel',{level:o.level})} className={`rounded-md px-3 py-1 text-sm ${p.level===o.level?'bg-primary font-semibold text-primary-foreground':'text-muted-foreground hover:bg-accent'}`}>{tr('plan.level_'+o.level)}{p.recommended===o.level?t('recommended'):''}</button>)}</div><span className="text-xs text-muted-foreground">{t('d_level_hint')}</span></div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[560px]"><thead><tr className="border-b text-xs text-muted-foreground">{['th_metric','th_start','th_now','th_30','th_target'].map((k,i)=><th key={k} className={`py-2 font-medium ${i?'text-right':'text-left'}`}>{t(k)}</th>)}<th/></tr></thead>
        <tbody>{['result','leading','process'].map(tier=>{const ms=(data.progress||[]).filter((m:any)=>m.tier===tier);return ms.length?<Fragment key={tier}><tr><td colSpan={6} className="pt-3 pb-1 text-[11px] text-muted-foreground">{t('tier_'+tier)}</td></tr>{ms.map((m:any)=>{const [k,label]=status(m);return <tr key={m.metric} className="border-b border-border/50"><td className="py-2">{m.label}</td><td className="text-right tabular-nums">{fmt(m.baseline)}</td><td className="text-right font-semibold tabular-nums">{fmt(m.current)}</td><td className="text-right tabular-nums">{fmt(at30(m))}</td><td className="text-right tabular-nums">{fmt(m.target)}</td><td className="pl-3 text-right"><span className={`rounded-full px-2 py-0.5 text-[11px] ${pill[k]}`}>{label}</span></td></tr>})}</Fragment>:null})}</tbody></table></div>
    </section>
    <section className="space-y-2"><h3 className="font-semibold">{t('focus')}</h3>
      <div className="grid gap-2 sm:grid-cols-3">{['site','content','conversion'].map(f=><button key={f} type="button" onClick={()=>action('plan.setFocus',{focus:f})} className={`rounded-lg border p-3 text-left text-xs text-muted-foreground ${(p.focus||'site')===f?'border-primary bg-primary/5':'hover:bg-accent/40'}`}><b className="mb-0.5 block text-sm text-foreground">{t('focus_'+f)}{(p.focus||'site')===f?' ✓':''}</b>{t('focus_'+f+'_desc')}</button>)}</div>
      <p className="text-xs text-muted-foreground">{t('d_focus_note')}</p>
    </section>
    <section className="space-y-2"><h3 className="font-semibold">{t('d_checkpoints')}</h3>
      <div className="relative space-y-4 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-0.5 before:bg-border">
        {[1,30,60,90].map(x=>{const c=p.checkpoints?.find((c:any)=>c.day===x),state=x===1||c?'fin':x===next?'now':'later'
          return <div key={x} className="relative"><span className={`absolute top-1 -left-5 size-3 rounded-full border-2 border-background ${state==='fin'?'bg-emerald-500':state==='now'?'bg-primary ring-2 ring-primary/30':'bg-muted-foreground/30'}`}/>
            <b className="text-sm">{t(x===1?'cp_start':'cp_day',{day:x,date:cpDate(x)})}{c?` · ${t('cp_done')}`:''}</b>
            <p className="mt-0.5 text-xs text-muted-foreground">{x===1?p.summary:c?c.summary:x===90?t('cp_final'):t('cp_auto')}</p>
            {c?.chat_id&&<Button size="sm" variant="ghost" className="mt-1 h-7 px-2" onClick={()=>openChat(c.chat_id)}>{t('cp_chat')}</Button>}</div>})}
      </div>
    </section>
    <section className="space-y-2"><h3 className="font-semibold">{t('d_auto')}</h3>
      <div className="overflow-hidden rounded-lg border">{auto.map(([id,key])=>{const s=sched.find(x=>x.id===id),on=!!s&&!s.disabled
        return <div key={id} className="flex items-center gap-3 border-t p-3 first:border-t-0"><button type="button" role="switch" aria-checked={on} disabled={!s} onClick={()=>toggle(id,on)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-40 ${on?'bg-primary':'bg-muted-foreground/30'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${on?'left-[18px]':'left-0.5'}`}/></button>
          <div className="min-w-0 flex-1"><b className="text-sm">{t(key)}</b><div className="text-xs text-muted-foreground">{t(key+'_desc',{model:model?.name||model?.model||t('model_unknown')})}{s?.last?` · ${t('auto_last',{time:String(s.last.started_at).slice(5,16).replace('T',' '),ok:s.last.ok?t('auto_ok'):t('auto_failed')})}${s.last.ok||!s.last.error?'':`：${String(s.last.error).slice(0,120)}`}`:''}</div></div></div>})}</div>
    </section>
    <div className="flex flex-wrap items-center gap-3 border-t pt-4">{draft(t('reset_goal'))}<span className="flex-1"/><span className="text-xs text-muted-foreground">{t('d_disclaimer')}</span></div>
  </div>
}
export function PlanCard({ctx}:{ctx:Ctx}){
  const [board,setBoard]=useState<any>(null)
  useEffect(()=>{runLocal('growth.board',{}).then(setBoard).catch(()=>{})},[ctx.rev])
  return <button type="button" onClick={()=>ctx.go('plan')} className="flex w-full items-center justify-between rounded-xl border bg-background p-4 text-sm hover:bg-muted/30"><span>{t('this_week')} {board?`${board.done}/${board.total}`:'—'}</span><ArrowRight className="h-4 w-4"/></button>
}
