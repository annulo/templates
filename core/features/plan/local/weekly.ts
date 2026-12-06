import { run as audit } from './audit'
import { scan as decay } from './decay'
import { refresh as keywords } from './keywords'
import { check as geo } from './geo'
import { scan, choose, board, all, weekOf } from './growth'
import { get } from './plan'

export const remote = ['prepare','model']
export const cloud = ['draftContext','draftDone','checkpoints']
const now=()=>new Date().toISOString()
/** Daily trigger, local Monday gate; retry incomplete steps rather than overlap weekly scanners. */
export async function prepare(input:{manual?:boolean},ctx:any){
  for(const row of all(ctx,'growth_preparations').filter(r=>r.week!==weekOf()&&r.draft_status==='ready'))ctx.db.update('growth_preparations',row.id,{draft_status:'expired',draft_at:''})
  if(!input.manual&&new Date().getDay()!==1)return {skipped:'Not Monday'}
  const week=weekOf(),previous=all(ctx,'growth_preparations').find(r=>r.week===week)
  if(previous?.status==='ready'&&!input.manual)return {skipped:'Already prepared'}
  if(previous?.status==='running'&&Date.now()-Date.parse(previous.started_at)<6*3600000)return {skipped:'Already running'}
  const run=previous||ctx.db.insert('growth_preparations',{week,status:'pending',draft_status:'pending'})
  ctx.db.update('growth_preparations',run.id,{status:'running',draft_status:'pending',started_at:now(),error:'',draft_at:''})
  const steps:any[]=[]
  try{
    for(const [name,fn] of [['audit',audit],['decay',decay],['keywords',keywords],['geo',geo]] as const){
      ctx.progress({message:name});const result=await fn({},ctx);
      const failed=(r:any):boolean=>!!r?.error||!!r?.summary?.failed?.length||[...(r?.channels||[]),...(r?.runs||[])].some(failed)
      if(failed(result))throw Error(`${name}: some source checks failed; inspect the source page and retry preparation`)
      steps.push({name,result,at:now()});ctx.db.update('growth_preparations',run.id,{steps:JSON.stringify(steps)})
    }
    scan({},ctx);const result=choose({},ctx)
    const ready=result.items.some(r=>['pending','doing'].includes(r.status)&&!r.batch_id)
    ctx.db.update('growth_preparations',run.id,{status:'ready',finished_at:now(),draft_status:ready?'ready':'empty',draft_at:ready?now():'',steps:JSON.stringify(steps)})
    checkpoints({},ctx)
    return {week,items:result.total,steps,draft_ready:ready}
  }catch(e:any){ctx.db.update('growth_preparations',run.id,{status:'failed',error:e.message,steps:JSON.stringify(steps)});throw e}
}
export function model(_: {},ctx:any){return ctx.agent.current()}
export function draftContext(input:{id:string},ctx:any){
  const r=ctx.db.get('growth_preparations',input.id)
  if(!r||r.status!=='ready'||r.week!==weekOf()||r.draft_status!=='ready')return {items:[],skipped:true}
  const items=board({},ctx).items.filter(i=>['pending','doing'].includes(i.status)&&!i.batch_id)
  if(ctx.chat_id)ctx.db.update('growth_preparations',r.id,{chat_id:String(ctx.chat_id)})
  return {id:r.id,items,steps:r.steps}
}
export function draftDone(input:{id:string;summary:string},ctx:any){const r=ctx.db.get('growth_preparations',input.id);if(!r)throw Error('Preparation not found');ctx.db.update('growth_preparations',r.id,{draft_status:'done',draft_at:'',chat_id:ctx.chat_id||'',summary:input.summary});return {ok:true}}
/** Populate one due timestamp per checkpoint; saving a checkpoint advances it. Old plans are backfilled here. */
export function checkpoints(_: {},ctx:any){
  const g=get({},ctx) as any;const p=g.plan
  if(!p||p.status!=='active')return {scheduled:false}
  const day=[30,60,90].find(d=>d>((p.start_phase||1)-1)*30&&!p.checkpoints.some((c:any)=>c.day===d))
  const at=day?new Date(Date.parse(p.start_date+'T09:00:00')+(day-1)*86400000).toISOString():''
  ctx.db.update('growth_plans',p.id,{checkpoint_at:at})
  return {day,at}
}
