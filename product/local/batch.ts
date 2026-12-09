import { all, list, parse } from './growth'
import { trackChange } from './_review'
import { run as auditRun } from './audit'
import { L } from './_i18n'

export const cloud = ['context','save','select','preview','history']
export const remote = ['verifyLive']
const iso=()=>new Date().toISOString()
export function context(input:{ids?:string[];id?:string},ctx:any){
  const batch=input.id?ctx.db.get('growth_batches',input.id):null
  const ids=input.ids||parse<string[]>(batch?.item_ids,[])
  return {batch:batch?{...batch,rows:parse(batch.rows,[]),selected_ids:parse(batch.selected_ids,[])}:null,items:list({},ctx).items.filter(r=>ids.includes(r.id)),channels:all(ctx,'channels').filter(c=>list({},ctx).items.some(r=>ids.includes(r.id)&&r.channel_id===c.id))}
}
export function save(input:{id?:string;kind:string;summary:string;rows:{id:string;before:string;after:string;reason:string;recommendation?:string;target_queries?:string[];question_ids?:string[]}[]},ctx:any){
  if(!ctx.chat_id)throw Error('Save a draft from its assistant conversation')
  if(!input.rows?.length)throw Error('Draft needs rows')
  const items=list({},ctx).items
  const chosen=input.rows.map(r=>items.find(i=>i.id===r.id))
  if(chosen.some(r=>!r)||new Set(input.rows.map(r=>r.id)).size!==input.rows.length)throw Error('Invalid item IDs')
  if(new Set(chosen.map(r=>r.kind)).size!==1)throw Error('One batch must contain the same kind of work')
  const existing=input.id?ctx.db.get('growth_batches',input.id):null
  if(input.id&&!existing)throw Error('Batch not found')
  if(existing&&existing.chat_id!==String(ctx.chat_id))throw Error('Continue the original conversation')
  if(chosen.some(r=>r.status==='waiting'||r.status==='done'))throw Error('Already live items need a new follow-up item')
  const rows=input.rows.map(r=>({id:r.id,before:String(r.before||''),after:String(r.after||''),reason:String(r.reason||'')}))
  // Editing a draft invalidates prior selection and preview; selection is never publishing approval.
  const body={kind:chosen[0].kind,summary:input.summary,rows:JSON.stringify(rows),item_ids:JSON.stringify(rows.map(r=>r.id)),selected_ids:'[]',chat_id:String(ctx.chat_id),status:'draft',preview_url:'',updated_at:iso()}
  const result=existing?(ctx.db.update('growth_batches',existing.id,body),existing):ctx.db.insert('growth_batches',{...body,created_at:iso()})
  for(const row of input.rows)ctx.db.update('growth_items',row.id,{batch_id:result.id,chat_id:String(ctx.chat_id),brief:row.after,status:'doing',...(row.recommendation&&['article','landing'].includes(row.recommendation)?{recommendation:row.recommendation}:{}),...(row.target_queries?{target_queries:JSON.stringify(row.target_queries)}:{}),...(row.question_ids?{question_ids:JSON.stringify(row.question_ids)}:{})})
  return {id:result.id}
}
export function select(input:{id:string;ids:string[]},ctx:any){
  const b=ctx.db.get('growth_batches',input.id);if(!b||!['draft','selected','preview','history'].includes(b.status))throw Error('Draft not found')
  const valid=new Set(parse<string[]>(b.item_ids,[]));if(input.ids.some(id=>!valid.has(id)))throw Error('Invalid selection')
  // 审草稿和预览是一步：草稿写完就整批推到预览站，用户对着对照表和预览勾选。已有预览时勾选不清掉它（没勾的在发布前由助手撤回）
  const previewed=b.status==='preview'&&!!b.preview_url
  ctx.db.update('growth_batches',b.id,{selected_ids:JSON.stringify([...new Set(input.ids)]),status:previewed?'preview':'selected',preview_url:previewed?b.preview_url:'',updated_at:iso()})
  return {chat_id:b.chat_id,selected:input.ids.length}
}
export function preview(input:{id:string;url:string},ctx:any){
  const b=ctx.db.get('growth_batches',input.id)
  // 草稿存完就整批做预览（不等勾选）；只能在写草稿的那段对话里登记
  if(!b||String(ctx.chat_id)!==b.chat_id)throw Error('Continue the original conversation first')
  if(!/^https?:\/\//.test(input.url))throw Error('A working preview URL is required')
  ctx.db.update('growth_batches',b.id,{preview_url:input.url,status:'preview',updated_at:iso()})
  return {preview_url:input.url,next:L(ctx,'请用户到增长计划页对照草稿和预览勾选要上线的，再回本对话确认发布；没勾的发布前撤回。','Ask the user to review the draft and preview together on the growth plan page, select what goes live, then confirm publishing in this conversation; revert unselected rows before publishing.')}
}
/** Called by the same conversation only AFTER explicit approval and production publishing. */
export async function verifyLive(input:{id:string;checks:{item_id:string;url:string;contains:string[]}[]},ctx:any){
  const b=ctx.db.get('growth_batches',input.id)
  if(!b||b.status!=='preview'||!b.preview_url||String(ctx.chat_id)!==b.chat_id)throw Error('Preview and original conversation required')
  const selected=parse<string[]>(b.selected_ids,[]);const items=list({},ctx).items
  if(!selected.length||input.checks.length!==selected.length||new Set(input.checks.map(c=>c.item_id)).size!==selected.length||input.checks.some(c=>!selected.includes(c.item_id)))throw Error('Verify exactly the selected items')
  const verified=[]
  for(const check of input.checks){
    const item=items.find(r=>r.id===check.item_id)!;const channel=ctx.db.get('channels',item.channel_id)
    const origins=[channel?.live_url,channel?.gsc_property,channel?.url,channel?.preview_url].filter(u=>u&&/^https?:\/\//.test(u)&&!u.includes('.preview.')).map(u=>new URL(u).origin)
    if(!origins.includes(new URL(check.url).origin)||check.url===b.preview_url||!check.contains?.length||check.contains.some(s=>!s.trim()))throw Error('Verify a production URL with concrete expected text')
    const res=await fetch(check.url);if(!res.ok)throw Error(`Live page returned ${res.status}`)
    if(res.url&&!origins.includes(new URL(res.url).origin))throw Error('Live URL redirected outside the production site')
    const html=await res.text();const text=ctx.html(html).text()
    if(!check.contains.every(s=>html.includes(s)||text.includes(s)))throw Error(`Expected changes are not live: ${check.url}`)
    verified.push({item,url:check.url})
  }
  // Re-run the real technical checks before marking a repair live. No text-only success for technical work.
  for(const channel_id of [...new Set(verified.filter(v=>v.item.kind==='technical').map(v=>v.item.channel_id))]){
    const result=await auditRun({channel_id,dry:true},ctx) as any
    if(result.preview)throw Error('Technical verification requires a published site')
    for(const {item} of verified.filter(v=>v.item.channel_id===channel_id&&v.item.kind==='technical')){
      const issue=ctx.db.get('site_issues',item.ref_id)
      const inspected=new Set((result.page_list||[]).map((p:any)=>p.url))
      if(issue&&issue.check!=='ai_crawlers'&&parse<string[]>(issue.pages,[]).filter(u=>!parse<string[]>(issue.ignored_pages,[]).includes(u)).some(u=>!inspected.has(u)))throw Error('Not every affected page was inspected; verify the remaining pages before completion')
      if(!issue||result.found?.some((f:any)=>f.check===issue.check))throw Error('Technical issue is still present on the live site')
    }
  }
  for(const {item,url} of verified){
    const kind=item.kind==='low_ctr'?'search_meta':item.ref_table==='site_issues'?'issue_fix':item.landing_id?'landing':item.topic_id?'article':'search_content'
    const ref=item.landing_id||all(ctx,'articles').find(a=>a.topic_id===item.topic_id)?.id||item.ref_id||item.id
    const change=trackChange(ctx,{kind,ref_id:ref,channel_id:item.channel_id,title:item.title,pages:[url]})
    ctx.db.update('site_changes',change.id,{growth_item_id:item.id,target_queries:JSON.stringify(item.target_queries),question_ids:JSON.stringify(item.question_ids)})
    ctx.db.update('growth_items',item.id,{status:'waiting',change_id:change.id,page:url,updated_at:iso()})
    const index=all(ctx,'index_status').find(r=>r.channel_id===item.channel_id&&r.page===url)
    if(index)ctx.db.update('index_status',index.id,{changed_at:iso()})
  }
  ctx.db.update('growth_batches',b.id,{status:'live',updated_at:iso()})
  return {verified:verified.length}
}
export function history(_: {},ctx:any){return {items:all(ctx,'site_changes').sort((a,b)=>String(b.live_at).localeCompare(String(a.live_at))).map(r=>({...r,discovery:parse(r.discovery,null)}))}}
