// Optional growth-plan integration: website-only templates keep their existing workflow.
const parse = (v: any, fallback: any = []) => { try { return typeof v === 'string' ? JSON.parse(v) : v ?? fallback } catch { return fallback } }
function rows(ctx: any, table: string): any[] {
  try { const result:any[]=[];let cursor='';do{const r=ctx.db.query(table,{limit:1000,cursor});result.push(...r.list);cursor=r.next_cursor||''}while(cursor);return result } catch { return [] }
}
export function attachGrowth(ctx: any, change: any, items?: any[]) {
  const article=change.kind==='article'?ctx.db.get('articles',change.ref_id):null
  // 内容事项（竞品新页、手动加的、关键词来的）常常不带网站（channel_id 为空）：按它自己的文章选题、落地页认出来，网站以发布的那个为准
  const own=(g:any)=>!!(article?.topic_id&&g.topic_id===article.topic_id||change.kind==='landing'&&g.landing_id===change.ref_id)
  const item=(items||rows(ctx,'growth_items')).find(g=>g.channel_id?g.channel_id===change.channel_id&&
    (g.change_id===change.id||g.ref_id===change.ref_id||g.id===change.ref_id||own(g)):g.status==='doing'&&own(g))
  if(!item)return
  ctx.db.update('site_changes',change.id,{growth_item_id:item.id,target_queries:item.target_queries||'[]',question_ids:item.question_ids||'[]'})
  ctx.db.update('growth_items',item.id,{status:'waiting',change_id:change.id,...(item.channel_id?{}:{channel_id:change.channel_id}),updated_at:new Date().toISOString()})
  return item
}
/** 补挂：发布时没认出来的（老数据、事项没带网站），在做的内容事项按选题 / 落地页找到已上线的改动挂上 */
export function relinkGrowth(ctx: any) {
  const items=rows(ctx,'growth_items').filter(g=>g.status==='doing'&&!g.change_id&&(g.topic_id||g.landing_id))
  if(!items.length)return 0
  let n=0
  for(const c of rows(ctx,'site_changes').filter(c=>!c.growth_item_id&&['article','landing'].includes(c.kind))){
    const hit=attachGrowth(ctx,c,items)
    if(hit){n++;items.splice(items.indexOf(hit),1)}
  }
  return n
}
export function finishGrowth(ctx: any, change: any, verdict: string, retry: string) {
  const item=rows(ctx,'growth_items').find(g=>g.change_id===change.id)
  if(!item)return
  ctx.db.update('growth_items',item.id,verdict==='better'?{status:'done',resolved_at:new Date().toISOString()}:{status:'pending',week:'',batch_id:'',chat_id:'',active_signal:true,retry_note:retry})
}
const pageKey=(url:string)=>{try{const u=new URL(url);return u.origin+u.pathname.replace(/\/$/,'')}catch{return url}}
/** Compare the same question AND engine, never an unrelated site's citation. Missing observations stay null. */
export function citationEvidence(ctx:any, change:any, pages:string[], end:number) {
  const wanted=new Set(parse(change.question_ids)), urls=new Set(pages.map(pageKey)), live=Date.parse(change.live_at)
  const groups=new Map<string,any[]>()
  for(const r of rows(ctx,'geo_results').filter(r=>r.channel_id===change.channel_id&&wanted.has(r.question_id)&&!r.error)){
    const key=r.question_id+':'+r.engine;groups.set(key,[...(groups.get(key)||[]),r])
  }
  return [...groups.values()].map(rs=>{
    rs.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))
    const before=rs.find(r=>Date.parse(r.created_at)<live), after=rs.find(r=>Date.parse(r.created_at)>=live&&Date.parse(r.created_at)<=end)
    const cites=(r:any)=>r?parse(r.cited_urls).some((u:string)=>urls.has(pageKey(u))):null
    const b=cites(before), a=cites(after)
    return {question_id:rs[0].question_id,question:rs[0].question,engine:rs[0].engine,before:b,after:a,started:b===false&&a===true}
  })
}
