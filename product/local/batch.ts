import { all, list, parse } from './growth'
import { trackChange } from './_review'
import { run as auditRun } from './audit'
import { L } from './_i18n'

export const cloud = ['context','save','select','preview','history']
export const remote = ['verifyLive','syncLive']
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
  if(existing&&parse<string[]>(existing.item_ids,[]).some(id=>pendingItem(ctx,existing,id)&&!input.rows.some(row=>row.id===id)))throw Error('Keep every pending item when editing a batch')
  if(chosen.some(r=>r.batch_id&&r.batch_id!==existing?.id))throw Error('Already assigned to another batch')
  const rows=input.rows.map(r=>({id:r.id,before:String(r.before||''),after:String(r.after||''),reason:String(r.reason||'')}))
  // Editing a draft invalidates prior selection and preview; selection is never publishing approval.
  const body={kind:chosen[0].kind,summary:input.summary,rows:JSON.stringify(rows),item_ids:JSON.stringify(rows.map(r=>r.id)),selected_ids:'[]',chat_id:String(ctx.chat_id),status:'draft',preview_url:'',updated_at:iso()}
  const result=existing?(ctx.db.update('growth_batches',existing.id,body),existing):ctx.db.insert('growth_batches',{...body,created_at:iso()})
  for(const row of input.rows)ctx.db.update('growth_items',row.id,{batch_id:result.id,chat_id:String(ctx.chat_id),brief:row.after,status:'doing',...(row.recommendation&&['article','landing'].includes(row.recommendation)?{recommendation:row.recommendation}:{}),...(row.target_queries?{target_queries:JSON.stringify(row.target_queries)}:{}),...(row.question_ids?{question_ids:JSON.stringify(row.question_ids)}:{})})
  return {id:result.id}
}
export function select(input:{id:string;ids:string[]},ctx:any){
  const b=ctx.db.get('growth_batches',input.id);if(!b||!['draft','selected','preview','history'].includes(b.status))throw Error('Draft not found')
  const valid=new Set(parse<string[]>(b.item_ids,[]));if(input.ids.some(id=>!valid.has(id)||!pendingItem(ctx,b,id)))throw Error('Invalid selection')
  // 审草稿和预览是一步：草稿写完就整批推到预览站，用户对着对照表和预览勾选。已有预览时勾选不清掉它（没勾的在发布前由助手撤回）
  // 页面点「发布选中的」：存勾选、记下发布请求的时间（卡片显示「正在发布」），再由页面把确认发进原对话（lib/shuttle.ts sendToChat）
  const previewed=b.status==='preview'&&!!b.preview_url
  const ids=[...new Set(input.ids)]
  ctx.db.update('growth_batches',b.id,{selected_ids:JSON.stringify(ids),status:previewed?'preview':'selected',preview_url:previewed?b.preview_url:'',...(previewed&&ids.length?{publish_requested_at:iso()}:{}),updated_at:iso()})
  const rows=parse<any[]>(b.rows,[]).filter(r=>pendingItem(ctx,b,r.id))
  const title=(r:any)=>String(ctx.db.get('growth_items',r.id)?.title||r.id).replace(/^[^：:]+[：:]/,'').trim()
  return {chat_id:b.chat_id,selected:ids.length,previewed,chosen:rows.filter(r=>ids.includes(r.id)).map(title),skipped:rows.filter(r=>!ids.includes(r.id)).map(title)}
}
type Check={item_id:string;url:string;contains:string[]}
function pendingItem(ctx:any,b:any,id:string){
  const item=ctx.db.get('growth_items',id)
  return item?.batch_id===b.id&&item.status==='doing'?item:null
}
export function preview(input:{id:string;url:string;checks?:Check[];version?:string},ctx:any){
  const b=ctx.db.get('growth_batches',input.id)
  // 草稿存完就整批做预览（不等勾选）；只能在写草稿的那段对话里登记
  if(!b||String(ctx.chat_id)!==b.chat_id)throw Error('Continue the original conversation first')
  if(!/^https?:\/\//.test(input.url))throw Error('A working preview URL is required')
  const rows=parse<any[]>(b.rows,[]).map(({check,version,...row})=>{
    const evidence=input.checks?.find(c=>c.item_id===row.id)
    if(!evidence){
      if(input.checks&&pendingItem(ctx,b,row.id))throw Error('Missing preview check')
      return row
    }
    const item=pendingItem(ctx,b,row.id)
    if(!item)throw Error('Item is no longer pending')
    production(ctx,item,{...b,preview_url:input.url},evidence)
    if(item.kind!=='technical'&&!evidence.contains.some(s=>s.trim().length>=8&&!row.before.includes(s.trim())))throw Error('Include distinctive new text from the preview')
    return {...row,check:evidence,version:input.version||''}
  })
  if(input.checks&&input.checks.length!==rows.filter(r=>r.check).length)throw Error('Invalid preview checks')
  ctx.db.update('growth_batches',b.id,{rows:JSON.stringify(rows),preview_url:input.url,status:'preview',updated_at:iso()})
  return {preview_url:input.url,next:L(ctx,'请用户到增长计划页「审核并发布」对照草稿和预览，勾选要上线的，点「发布选中的」：会往本对话发一句确认，收到后撤回没勾的、发布、batch.verifyLive。本轮到此为止。','Ask the user to open "Review & publish" on the growth plan page, compare the draft with the preview, select what goes live and click "Publish selected": that sends a confirmation into this conversation; then revert unselected rows, publish and run batch.verifyLive. Stop this turn here.')}
}
function production(ctx:any,item:any,b:any,check:Check){
  const channel=ctx.db.get('channels',item.channel_id)
  const origins=[channel?.live_url,channel?.gsc_property,channel?.url]
    .filter(u=>u&&/^https?:\/\//.test(u)&&!u.includes('.preview.')).map(u=>new URL(u).origin)
  const url=new URL(check.url)
  if(!origins.includes(url.origin)||url.origin===new URL(b.preview_url).origin||url.username||url.password||
    !check.contains?.length||check.contains.some(s=>!s.trim()))throw Error('Verify a production URL with concrete expected text')
  return url
}
const clean=(s:string)=>String(s||'').replace(/\s+/g,' ').trim()
// Old drafts with explicit SEO fields can be verified conservatively without asking the assistant again.
function legacyCheck(item:any,row:any){
  const m=clean(row.after).match(/^(?:标题|title)[:：]\s*(.+?)[；;]\s*(?:描述|description)[:：]\s*(.+?)(?:[；;]|正文|$)/i)
  if(!item.page||!m||m[1].length<8||m[2].length<12||clean(row.before).includes(clean(m[1])))return
  return {item_id:item.id,url:item.page,contains:[clean(m[1]),clean(m[2])]}
}
async function inspect(ctx:any,b:any,check:Check,legacy=false){
  const item=pendingItem(ctx,b,check.item_id)
  if(!item)throw Error('Item is no longer pending')
  const url=production(ctx,item,b,check)
  const res=await fetch(url.href)
  if(!res.ok)throw Error(`Live page returned ${res.status}`)
  const actual=new URL(res.url||url.href)
  if(actual.origin!==url.origin||actual.pathname.replace(/\/$/,'')!==url.pathname.replace(/\/$/,'')||actual.search!==url.search)throw Error('Unexpected redirect')
  const doc=ctx.html(await res.text())
  const title=clean(doc.find('title')[0]?.text)
  const description=clean(doc.find('meta[name="description" i]')[0]?.attrs.content)
  const content=[title,description,clean(doc.text())]
  if(legacy?title!==check.contains[0]||description!==check.contains[1]:
    !check.contains.every(s=>content.some(text=>text.includes(clean(s)))))throw Error('Expected changes are not live')
  return {item,url:check.url}
}
async function auditTechnical(ctx:any,verified:{item:any;url:string}[]){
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
}
function record(ctx:any,b:any,verified:{item:any;url:string}[]){
  const current=ctx.db.get('growth_batches',b.id)
  if(!current||current.status!=='preview'||current.rows!==b.rows||current.preview_url!==b.preview_url||current.selected_ids!==b.selected_ids)return 0
  let count=0
  for(const {item,url} of verified){
    if(!pendingItem(ctx,b,item.id))continue
    count++
    const kind=item.kind==='low_ctr'?'search_meta':item.ref_table==='site_issues'?'issue_fix':item.landing_id?'landing':item.topic_id?'article':'search_content'
    const ref=item.landing_id||(item.topic_id&&all(ctx,'articles').find(a=>a.topic_id===item.topic_id)?.id)||item.ref_id||item.id
    const change=trackChange(ctx,{kind,ref_id:ref,channel_id:item.channel_id,title:item.title,pages:[url]})
    ctx.db.update('site_changes',change.id,{growth_item_id:item.id,target_queries:JSON.stringify(parse(item.target_queries,[])),question_ids:JSON.stringify(parse(item.question_ids,[]))})
    ctx.db.update('growth_items',item.id,{status:'waiting',change_id:change.id,page:url,updated_at:iso()})
    const index=all(ctx,'index_status').find(r=>r.channel_id===item.channel_id&&r.page===url)
    if(index)ctx.db.update('index_status',index.id,{changed_at:iso()})
  }
  const remaining=parse<string[]>(b.item_ids,[]).filter(id=>pendingItem(ctx,b,id))
  const selected=parse<string[]>(b.selected_ids,[]).filter(id=>remaining.includes(id))
  if(count||!remaining.length)ctx.db.update('growth_batches',b.id,{status:remaining.length?'preview':'live',selected_ids:JSON.stringify(selected),updated_at:iso()})
  return count
}
/** Assistant publishing still requires the original chat and exact selection. */
export async function verifyLive(input:{id:string;checks:Check[]},ctx:any){
  const b=ctx.db.get('growth_batches',input.id)
  if(!b||b.status!=='preview'||!b.preview_url||String(ctx.chat_id)!==b.chat_id)throw Error('Preview and original conversation required')
  const selected=parse<string[]>(b.selected_ids,[])
  if(!selected.length||input.checks.length!==selected.length||new Set(input.checks.map(c=>c.item_id)).size!==selected.length||input.checks.some(c=>!selected.includes(c.item_id)))throw Error('Verify exactly the selected items')
  const verified=[]
  for(const check of input.checks)verified.push(await inspect(ctx,b,check))
  await auditTechnical(ctx,verified)
  const count=record(ctx,b,verified)
  if(count!==verified.length)throw Error('Preview changed, refresh the batch')
  // 没勾的在发布前已从站点撤回（第 7 步）：退回待做，不再挂在这批里让用户对着一个已经没有它们的预览「审核并发布」
  const skipped=parse<string[]>(b.item_ids,[]).filter(id=>!selected.includes(id)&&pendingItem(ctx,b,id))
  for(const id of skipped)ctx.db.update('growth_items',id,{status:'pending',batch_id:'',chat_id:'',updated_at:iso()})
  if(skipped.length)ctx.db.update('growth_batches',b.id,{status:'live',item_ids:JSON.stringify(parse<string[]>(b.item_ids,[]).filter(id=>!skipped.includes(id))),updated_at:iso()})
  return {verified:count,returned:skipped.length}
}
/** Read-only on the website. Callers cannot supply URLs, approval or verification text. */
export async function syncLive(input:{id?:string},ctx:any){
  const result={verified:0,missing:0,failed:0,pending:0}
  const batches=input.id?[ctx.db.get('growth_batches',input.id)]:all(ctx,'growth_batches')
  for(const b of batches){
    if(b?.status!=='preview'||!b.preview_url)continue
    const verified=[]
    for(const row of parse<any[]>(b.rows,[])){
      const item=pendingItem(ctx,b,row.id)
      if(!item)continue
      const check=row.check||legacyCheck(item,row)
      if(!check||check.item_id!==row.id){result.missing++;continue}
      try{
        const page=await inspect(ctx,b,check,!row.check)
        if(item.kind==='technical')await auditTechnical(ctx,[page])
        verified.push(page)
      }catch(e:any){
        if(e.message==='Expected changes are not live')result.pending++
        else {result.failed++;ctx.log('Check '+row.id+': '+e.message)}
      }
    }
    result.verified+=record(ctx,b,verified)
  }
  return result
}
export function history(_: {},ctx:any){return {items:all(ctx,'site_changes').sort((a,b)=>String(b.live_at).localeCompare(String(a.live_at))).map(r=>({...r,discovery:parse(r.discovery,null)}))}}
