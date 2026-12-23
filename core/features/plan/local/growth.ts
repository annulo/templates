import { L } from './_i18n'
import { expectedCtr } from './_gsc'
import { originsJson } from '../lib/origins'
import { create as createLanding } from './landing'
import { backfillCorrections } from './_geo_fix'
import { relinkGrowth } from './_growth_review'

export const cloud = ['scan', 'list', 'board', 'mark', 'markSeen', 'add', 'choose', 'toContent', 'merge', 'rebuild', 'more']
export const parse = <T,>(v: any, fallback: T): T => { try { return typeof v === 'string' ? JSON.parse(v) : v ?? fallback } catch { return fallback } }
export function all(ctx: any, table: string): any[] {
  const rows: any[] = []; let cursor = ''
  try { do { const r = ctx.db.query(table, { limit: 1000, cursor }); rows.push(...r.list); cursor = r.next_cursor || '' } while (cursor) } catch {}
  return rows
}
const now = () => new Date().toISOString()
export function weekOf(ms = Date.now()) {
  const d = new Date(ms); d.setDate(d.getDate() - (d.getDay() + 6) % 7)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
const norm = (s: any) => String(s || '').trim().normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
const pending = (r: any) => !r.status || r.status === 'pending'
const plan = (ctx: any) => all(ctx,'growth_plans').find(p=>p.status==='active')
export type Item = Record<string, any> & { key: string; kind: string; title: string }
export const criticalChecks = ['http_error', 'noindex', 'canonical_home', 'ai_crawlers']
const evidence = (type: string, row: any, label: string) => ({ type, id: row.id, label, channel_id: row.channel_id || '' })
/** Monthly upside is an ordering estimate, not a traffic promise. */
export function estimate(kind: string, r: any): number | null {
  const impressions = r.nb_impressions ?? r.impressions
  const clicks = r.nb_clicks ?? r.clicks
  if (kind === 'decay') { const trend=parse<number[]>(r.trend,[]); const previous=trend.length>1?trend[trend.length-2]:null; return Number.isFinite(previous)&&Number.isFinite(r.clicks)?Math.max(0,previous!-r.clicks)*30/28:null }
  if (!Number.isFinite(impressions) || !Number.isFinite(clicks)) return null
  const rank = r.nb_position ?? r.position
  const ctr = kind === 'striking' ? expectedCtr(10) : Number.isFinite(rank) && rank > 0 ? expectedCtr(rank) : null
  return ctr == null ? null : Math.max(0, impressions*ctr-clicks)*30/28
}
export function compare(a: any, b: any, focus = 'site') {
  if (!!a.critical !== !!b.critical) return a.critical ? -1 : 1
  if ((a.estimated_clicks == null) !== (b.estimated_clicks == null)) return a.estimated_clicks == null ? 1 : -1
  // Focus only breaks comparable estimates, never puts an unknown ahead of measured upside.
  const boost = (r: any) => r.area === focus ? 1.05 : 1
  return (b.estimated_clicks ?? 0)*boost(b)-(a.estimated_clicks ?? 0)*boost(a) || Number(b.area===focus)-Number(a.area===focus) || a.key.localeCompare(b.key)
}
export function signals(ctx: any): Item[] {
  const out: Item[] = []
  const add = (r: Item) => out.push({ area:'site', critical:false, estimated_clicks:null, evidence:[], ...r })
  for (const p of all(ctx,'search_pages').filter(p=>!p.status && ['low_ctr','striking_distance'].includes(p.opportunity))) {
    const kind = p.opportunity==='low_ctr' ? 'low_ctr' : 'striking'
    add({ key:`${kind}:${p.channel_id}:${p.page}`, kind, channel_id:p.channel_id, page:p.page, ref_table:'search_pages', ref_id:p.id,
      title:L(ctx,`${kind==='low_ctr'?'改善点击率':'争取首页排名'}：${p.page}`,`${kind==='low_ctr'?'Improve CTR':'Reach page one'}: ${p.page}`),
      estimated_clicks:estimate(kind,p), formula:L(ctx,`（28 天曝光 × ${kind==='low_ctr'?'同排名通常点击率':'首页第 10 位参考点击率'} − 当前点击）× 30/28，最低为 0`, `(28-day impressions × ${kind==='low_ctr'?'typical CTR at this rank':'reference CTR at position 10'} − clicks) × 30/28, floored at zero`),
      evidence:[evidence('search',p,p.page)], why:L(ctx,`近 28 天曝光 ${p.nb_impressions??p.impressions}，点击 ${p.nb_clicks??p.clicks}`,`28-day impressions ${p.nb_impressions??p.impressions}, clicks ${p.nb_clicks??p.clicks}`) })
  }
  for (const d of all(ctx,'content_decay').filter(d=>d.status!=='dismissed')) add({key:`decay:${d.channel_id}:${d.page}`,kind:'decay',channel_id:d.channel_id,page:d.page,ref_table:'content_decay',ref_id:d.id,title:L(ctx,`恢复下滑流量：${d.page}`,`Recover lost traffic: ${d.page}`),estimated_clicks:estimate('decay',d),formula:L(ctx,'（对照期 28 天点击 − 当前点击）× 30/28，最低为 0','(Reference 28-day clicks − current clicks) × 30/28, floored at zero'),why:L(ctx,`上期 → 当前点击：${parse<number[]>(d.trend,[]).slice(-2).join(' → ')||'—'}`,`Previous → current clicks: ${parse<number[]>(d.trend,[]).slice(-2).join(' → ')||'—'}`),evidence:[evidence('decay',d,d.page)]})
  const issues = all(ctx,'site_issues').filter(i=>i.status==='open')
  for(const i of issues.filter(i=>criticalChecks.includes(i.check) && i.severity==='high')) {
    const ignored = new Set(parse<string[]>(i.ignored_pages,[]))
    const pages = parse<string[]>(i.pages,[]).filter(u=>!ignored.has(u))
    if (!pages.length && i.check!=='ai_crawlers') continue
    add({key:`issue:${i.id}`,kind:'technical',critical:true,channel_id:i.channel_id,page:pages[0]||'',pages,ref_table:'site_issues',ref_id:i.id,title:i.title,why:i.detail||i.description||'',evidence:[evidence('issue',i,i.title)]})
  }
  for(const i of all(ctx,'index_status').filter(i=>i.inspected_at && !['indexed','alternate'].includes(i.state))) {
    if(issues.some(x=>x.channel_id===i.channel_id && x.severity==='high' && criticalChecks.includes(x.check) && parse<string[]>(x.pages,[]).includes(i.page))) continue
    add({key:`index:${i.channel_id}:${i.page}`,kind:'indexing',channel_id:i.channel_id,page:i.page,ref_table:'index_status',ref_id:i.id,title:L(ctx,`检查未收录网页：${i.page}`,`Investigate unindexed page: ${i.page}`),why:i.coverage||i.state,evidence:[evidence('index',i,i.coverage||i.state)]})
  }
  const keywords=all(ctx,'keywords').filter(k=>k.status!=='dismissed'), topics=all(ctx,'topics')
  const groups = new Map<string,Item>()
  const content = (channel: string, theme: string, origin: any, extra: any = {}) => {
    const key=`content:${channel||''}:${norm(theme)}`
    const old=groups.get(key)
    if(old){if(extra.topic_id&&!old.topic_id)old.topic_id=extra.topic_id;old.evidence.push(origin);old.target_queries=[...new Set([...(old.target_queries||[]),...(extra.target_queries||[])])];old.question_ids=[...new Set([...(old.question_ids||[]),...(extra.question_ids||[])])];return}
    groups.set(key,{key,kind:'new_content',area:'content',channel_id:channel||'',title:theme,evidence:[origin],estimated_clicks:null,critical:false,recommendation:'',...extra})
  }
  for(const k of keywords.filter(k=>!k.target_page && !k.article_id && ['open','quick_win','unranked'].includes(k.bucket))) content(k.channel_id,k.cluster||k.keyword,evidence('keyword',k,k.keyword),{target_queries:[k.keyword]})
  for(const t of topics.filter(t=>t.status==='idea' && ['search','keyword','geo','competitor'].includes(t.source))) {
    const origins=parse<any[]>(t.origins,[]); const kw=keywords.find(k=>k.topic_id===t.id||origins.some(o=>o.type==='keyword'&&o.id===k.id))
    const channel=kw?.channel_id||origins.find(o=>o.channel_id)?.channel_id||t.channel_id||''
    content(channel,kw?.cluster||t.search_query||t.title,evidence('topic',t,t.title),{topic_id:t.id,target_queries:t.search_query?[t.search_query]:[],question_ids:origins.filter(o=>['geo','geo_question'].includes(o.type)).map(o=>o.id)})
  }
  // AI 说错品牌：按纠正表（websites 的 geo_corrections）一个问题一条事项，几个 AI 的纠正挂在一起；没结束的才算信号。
  // 状态在 scan 里按纠正同步：有待处理（open / still_wrong）→ 待做；都改了官网 → 已上线，等数据；都改口了 → 完成
  try{backfillCorrections(ctx)}catch{}
  const corrections=all(ctx,'geo_corrections'), hasCorrections=corrections.length>0
  const byQuestion=new Map<string,any[]>()
  for(const c of corrections.filter(c=>!['corrected','dismissed'].includes(c.status))){const k=`${c.channel_id}:${c.question_id}`;byQuestion.set(k,[...(byQuestion.get(k)||[]),c])}
  for(const [k,cs] of byQuestion) add({key:`brand:${k}`,kind:'brand',channel_id:cs[0].channel_id,title:L(ctx,`纠正 AI 品牌介绍：${cs[0].question}`,`Correct AI brand facts: ${cs[0].question}`),why:cs.map(c=>c.report).filter(Boolean).join(' · '),ref_table:'geo_corrections',ref_id:cs[0].id,question_ids:[cs[0].question_id],evidence:cs.map(c=>evidence('geo_correction',c,`${c.engine}: ${c.report||c.question}`))})
  const latest=new Map<string,any>()
  for(const g of all(ctx,'geo_results')) { const key=`${g.channel_id}:${g.question_id||g.question}:${g.engine}`;if(!latest.has(key)||String(g.created_at)>String(latest.get(key).created_at))latest.set(key,g) }
  for(const g of latest.values()) {
    if(g.user_report && !hasCorrections) add({key:`brand:${g.channel_id}:${g.question_id||g.id}`,kind:'brand',channel_id:g.channel_id,title:L(ctx,`纠正 AI 品牌介绍：${g.question}`,`Correct AI brand facts: ${g.question}`),why:g.user_report,ref_table:'geo_results',ref_id:g.id,question_ids:[g.question_id].filter(Boolean),evidence:[evidence('geo_question',{...g,id:g.question_id||g.id},g.question)]})
    else if(!g.user_report && !g.cited && g.kind!=='facts') {
      const q=all(ctx,'geo_questions').find(q=>q.id===g.question_id)
      content(g.channel_id,q?.theme||q?.cluster||g.question,evidence('geo_question',{...g,id:g.question_id||g.id},g.question),{question_ids:[g.question_id].filter(Boolean)})
    }
  }
  // 竞品新页面只收判断为高相关、要跟的（competitors.judge）；没判断、改版批量、已覆盖的不进
  for(const c of all(ctx,'competitor_pages').filter(c=>c.is_new&&!c.topic_id&&!c.removed_at&&!c.burst&&c.relevance==='high'&&['new','improve'].includes(c.follow)))content(c.channel_id||'',c.title||c.url,evidence('competitor_page',c,`${c.title||c.url}${c.value_reason?' · '+c.value_reason:''}${c.demand?' · '+L(ctx,`我们相关搜索曝光 ${c.demand}`,`our related impressions ${c.demand}`):''}`))
  for(const g of groups.values()) add({...g,evidence:g.evidence.filter((e:any,i:number,a:any[])=>a.findIndex(x=>x.type===e.type&&x.id===e.id)===i),why:L(ctx,`${g.evidence.length} 条相关证据；按搜索意图推荐文章或落地页`,`${g.evidence.length} supporting signals; recommend an article or landing page based on intent`)})
  // 换一种改法只给会影响点击的改动（标题描述、补内容、刷新），而且真有数据、没变好；体检修复、文章、落地页和没数据的不算
  for(const c of all(ctx,'site_changes').filter(c=>!c.growth_item_id&&c.status==='reviewed'&&['flat','worse'].includes(c.verdict)&&['search_meta','search_content','decay','refresh'].includes(c.kind))) add({key:`retry:${c.id}`,kind:'retry',channel_id:c.channel_id,page:parse<string[]>(c.pages,[])[0]||'',ref_id:c.ref_id,ref_table:c.ref_table,change_id:c.id,title:c.title,why:c.summary,retry_note:L(ctx,'换一种改法：先复核意图、收录与证据，不重复原方案。','Try a different approach: revisit intent, indexing and evidence instead of repeating the previous change.'),evidence:[evidence('change',c,c.title)]})
  const unique=new Map<string,Item>();for(const item of out){const old=unique.get(item.key);if(old){old.evidence.push(...item.evidence);old.why=[old.why,item.why].filter(Boolean).join(' · ')}else unique.set(item.key,item)}
  return [...unique.values()].sort((a,b)=>compare(a,b,plan(ctx)?.focus))
}
const encode = (r: any) => ({...r,evidence:JSON.stringify(r.evidence||[]),target_queries:JSON.stringify(r.target_queries||[]),question_ids:JSON.stringify(r.question_ids||[])})
const decode = (r: any) => ({...r,status:r.status||'pending',evidence:parse<any[]>(r.evidence,[]),target_queries:parse<string[]>(r.target_queries,[]),question_ids:parse<string[]>(r.question_ids,[]),action:parse<any>(r.action,null)})
/** Preserve old IDs and completed work; never delete an item while a conversation/review owns it. */
export function scan(_: {},ctx:any) {
  const old=all(ctx,'growth_items'), current=signals(ctx), keys=new Set(current.map(r=>r.key)), kept=new Set<string>()
  let added=0
  for(const r of current){
    const previous=old.find(o=>o.key===r.key || !o.channel_id && o.key===`${r.kind}:${r.page}`)
    const body={...encode(r),active_signal:true,scanned_at:now()}
    if(previous){kept.add(previous.id);ctx.db.update('growth_items',previous.id,body)}
    else {ctx.db.insert('growth_items',{...body,status:'pending',seen:false,first_seen:now()});added++}
  }
  for(const r of old){
    if(['leads_high','leads_stale'].includes(r.kind)){ctx.db.update('growth_items',r.id,{status:'dismissed',active_signal:false,week:''});continue}
    if(!keys.has(r.key)&&!kept.has(r.id)&&!r.legacy_id&&!r.manual&&r.active_signal!==false)ctx.db.update('growth_items',r.id,{active_signal:false})
    // 信号没了、还没开始做的（没草稿、没对话）：移出本周，不占名额（比如竞品页判断为不值得跟、旧的「换一种改法」）
    if(!keys.has(r.key)&&!kept.has(r.id)&&!r.legacy_id&&!r.manual&&pending(r)&&r.week&&!r.batch_id&&!r.chat_id)ctx.db.update('growth_items',r.id,{week:''})
    if(r.kind==='brand'&&r.ref_table==='geo_corrections'){const qid=parse<string[]>(r.question_ids,[])[0];const cs=all(ctx,'geo_corrections').filter(c=>c.channel_id===r.channel_id&&c.question_id===qid&&c.status!=='dismissed');const next=!cs.length?null:cs.every(c=>c.status==='corrected')?'done':cs.some(c=>['open','still_wrong'].includes(c.status))?(r.status==='waiting'||r.status==='done'?'pending':null):'waiting';if(next&&next!==r.status)ctx.db.update('growth_items',r.id,{status:next,...(next==='done'?{resolved_at:now()}:{}),...(next==='pending'?{retry_note:L(ctx,'下一轮 AI 还是说错，换一种改法：把正确说法写进更多页面或第三方资料。','The AI still has it wrong; try another fix: state the fact on more pages or third-party listings.')}:{})});continue}
    if(r.status==='waiting'&&r.change_id){const c=ctx.db.get('site_changes',r.change_id);if(c&&['reviewed','no_data'].includes(c.status))ctx.db.update('growth_items',r.id,{status:c.verdict==='better'?'done':'pending',week:c.verdict==='better'?r.week:'',batch_id:c.verdict==='better'?r.batch_id:'',chat_id:c.verdict==='better'?r.chat_id:'',active_signal:true,retry_note:c.verdict==='better'?'':L(ctx,'这次未见改善，先审查意图与收录，再换一种改法。','No improvement yet; review intent and indexing, then try a different approach.'),resolved_at:now()})}
  }
  migrate(ctx)
  relinkGrowth(ctx)
  return {items:current.length,new:added}
}
function migrate(ctx:any){
  const p=plan(ctx);if(!p)return
  const old=all(ctx,'growth_items')
  for(const i of all(ctx,'plan_items').filter(i=>i.plan_id===p.id)){
    if(old.some(g=>g.legacy_id===i.id))continue
    const action=parse<any>(i.action,null);if(action?.view==='leads'||i.area==='leads')continue
    ctx.db.insert('growth_items',{key:`legacy:${i.id}`,kind:'legacy',legacy_id:i.id,title:i.title,why:i.why,area:i.area,action:i.action,status:i.status==='done'?'done':i.status==='skipped'?'dismissed':'pending',week:'',estimated_clicks:null,evidence:'[]',active_signal:true,chat_id:'',first_seen:i.created_at||now()})
  }
}
export function list(_: {},ctx:any){migrate(ctx);return {items:all(ctx,'growth_items').map(decode).sort((a,b)=>compare(a,b,plan(ctx)?.focus))}}
export function choose(input:{limit?:number},ctx:any){
  const week=weekOf(); const items=list({},ctx).items
  // Carry in-flight items; completed rows remain in their historical week.
  for(const r of items.filter(r=>r.week&&r.week!==week&&(pending(r)||r.status==='doing')))ctx.db.update('growth_items',r.id,{week})
  // Newly detected critical issues displace an unstarted lower-priority item if this week is full.
  const current=items.filter(r=>r.week===week&&r.status!=='dismissed'||r.week&&r.week!==week&&(pending(r)||r.status==='doing'))
  for(const urgent of items.filter(r=>r.critical&&pending(r)&&!r.week&&r.active_signal!==false)){
    if(current.length>=8){const replace=[...current].reverse().find(r=>!r.critical&&pending(r)&&!r.batch_id);if(!replace)break;ctx.db.update('growth_items',replace.id,{week:''});current.splice(current.indexOf(replace),1)}
    ctx.db.update('growth_items',urgent.id,{week});urgent.week=week;current.push(urgent)
  }
  const carried=items.filter(r=>r.week===week&&r.status!=='dismissed'||r.week&&r.week!==week&&(pending(r)||r.status==='doing')).length
  const n=Math.max(0,Math.min(8,Math.max(5,input.limit||6))-carried)
  for(const r of items.filter(r=>pending(r)&&!r.week&&r.active_signal!==false).slice(0,n))ctx.db.update('growth_items',r.id,{week})
  return board({},ctx)
}
export function board(_: {},ctx:any){
  try{relinkGrowth(ctx)}catch(e:any){ctx.log?.('relinkGrowth: '+(e?.message??e))}
  const items=list({},ctx).items, week=weekOf(), current=items.filter(r=>r.week===week&&r.status!=='dismissed')
  return {week,items:current,backlog:items.filter(r=>pending(r)&&r.week!==week&&(r.active_signal!==false||r.retry_note&&r.kind!=='retry')),history:items.filter(r=>['waiting','done'].includes(r.status)),done:current.filter(r=>['waiting','done'].includes(r.status)).length,total:current.length,batches:all(ctx,'growth_batches').map(b=>({...b,rows:parse(b.rows,[]),selected_ids:parse(b.selected_ids,[])}))}
}
export function mark(input:{id:string;status:string},ctx:any){const r=ctx.db.get('growth_items',input.id);if(!r)throw Error('Item not found');if(!['pending','doing','done','dismissed',''].includes(input.status))throw Error('Invalid status');ctx.db.update('growth_items',r.id,{status:input.status||'pending',seen:true,status_week:weekOf()});return {ok:true}}
export function markSeen(input:{ids?:string[]},ctx:any){for(const r of all(ctx,'growth_items').filter(r=>!input.ids||input.ids.includes(r.id)))ctx.db.update('growth_items',r.id,{seen:true});return {ok:true}}
export function add(input:{id?:string;channel_id?:string;query?:string;keyword_ids?:string[];question_ids?:string[];page?:string;format?:string},ctx:any):any{
  if(input.id){const r=ctx.db.get('growth_items',input.id);if(!r)throw Error('Item not found');ctx.db.update('growth_items',r.id,{week:weekOf(),status:pending(r)||r.status==='dismissed'?'pending':r.status});return {id:r.id,added:true}}
  if((input.question_ids?.length||0)>1)return {ids:input.question_ids!.map(id=>add({...input,query:undefined,question_ids:[id]},ctx).id),added:true}
  scan({},ctx)
  const rows=list({},ctx).items; const ids=new Set([...(input.keyword_ids||[]),...(input.question_ids||[])])
  const hit=rows.find(r=>r.channel_id===(input.channel_id||'')&&((input.page&&r.page===input.page)||(input.query&&norm(r.title)===norm(input.query))||r.evidence.some((e:any)=>ids.has(e.id))||r.question_ids.some((id:string)=>ids.has(id))))
  if(hit){ctx.db.update('growth_items',hit.id,{target_queries:JSON.stringify([...new Set([...hit.target_queries,...(input.query?[input.query]:[])])]),question_ids:JSON.stringify([...new Set([...hit.question_ids,...(input.question_ids||[])])]),evidence:JSON.stringify([...hit.evidence,...(input.keyword_ids||[]).filter(id=>!hit.evidence.some((e:any)=>e.type==='keyword'&&e.id===id)).map(id=>({type:'keyword',id,label:input.query||id,channel_id:input.channel_id}))])});return add({id:hit.id},ctx)}
  const title=input.query||input.page||all(ctx,'geo_questions').find(q=>ids.has(q.id))?.question||all(ctx,'keywords').find(k=>ids.has(k.id))?.cluster||'Content'
  const key=`content:${input.channel_id||''}:${norm(title)}`
  const existing=rows.find(r=>r.key===key);if(existing)return add({id:existing.id},ctx)
  const r=ctx.db.insert('growth_items',encode({key,kind:input.page?'page':'new_content',area:input.page?'site':'content',title,channel_id:input.channel_id||'',page:input.page||'',week:weekOf(),status:'pending',active_signal:true,manual:true,estimated_clicks:null,recommendation:input.format||'',target_queries:input.query?[input.query]:[],question_ids:input.question_ids||[],evidence:[...(input.keyword_ids||[]).map(id=>({type:'keyword',id,label:title,channel_id:input.channel_id})),...(input.question_ids||[]).map(id=>({type:'geo_question',id,label:title,channel_id:input.channel_id}))]}))
  return {id:r.id,added:true}
}
/** Assistant merges only explicitly related evidence, preserving source records for audit. */
export function merge(input:{id:string;ids:string[];reason:string},ctx:any){
  const items=list({},ctx).items;const target=items.find(r=>r.id===input.id)
  const others=items.filter(r=>input.ids.includes(r.id)&&r.id!==input.id)
  if(!target||!input.reason||[target,...others].some(r=>r.kind!=='new_content'||!pending(r)||r.channel_id!==target.channel_id))throw Error('Only pending content for the same site can be merged with a reason')
  ctx.db.update('growth_items',target.id,{evidence:JSON.stringify([target,...others].flatMap(r=>r.evidence)),target_queries:JSON.stringify([...new Set([target,...others].flatMap(r=>r.target_queries))]),question_ids:JSON.stringify([...new Set([target,...others].flatMap(r=>r.question_ids))]),why:input.reason})
  for(const r of others)ctx.db.update('growth_items',r.id,{status:'dismissed',week:'',retry_note:`Merged into ${target.id}: ${input.reason}`})
  return {id:target.id}
}
const SITE_TYPES=['creght_site','wordpress']
function siteFor(ctx:any,id?:string):string{
  const own=id&&ctx.db.get('channels',id)
  if(own&&SITE_TYPES.includes(own.type))return own.id
  const sites=all(ctx,'channels').filter(c=>SITE_TYPES.includes(c.type)&&c.status!=='disabled').sort((a,b)=>Number(b.type==='creght_site')-Number(a.type==='creght_site'))
  if(!sites.length)throw Error(L(ctx,'做落地页要先有一个能发布的网站：到「网站和账号」接入 creght 站点或 WordPress','A landing page needs a publishable site first: connect a creght site or WordPress under Sites & accounts'))
  return sites[0].id
}
/** 这周的做完了、想多做：从「还可以做」里按价值再挑 n 件（默认 3）进本周；严重问题优先，和 board 的候选同一个顺序 */
export function more(input:{n?:number},ctx:any){
  const n=Math.max(1,Math.min(10,Number(input?.n)||3))
  const picked=board({},ctx).backlog.slice(0,n)
  for(const r of picked)ctx.db.update('growth_items',r.id,{week:weekOf(),status:'pending'})
  return {added:picked.length,ids:picked.map((r:any)=>r.id)}
}
export function toContent(input:{id:string;format:'article'|'landing'},ctx:any){
  const item=list({},ctx).items.find(r=>r.id===input.id);if(!item||item.kind!=='new_content')throw Error('Content item not found')
  if(input.format!=='article'&&input.format!=='landing')throw Error('Choose article or landing')
  if(input.format==='landing'){
    // 竞品、手动加的新内容不带网站：用这个事项的网站，没有就用项目里能发布的那个网站（creght 优先）
    const channel=siteFor(ctx,item.channel_id)
    if(channel!==item.channel_id)ctx.db.update('growth_items',item.id,{channel_id:channel})
    const id=item.landing_id||createLanding({channel_id:channel,title:item.title,goal:item.brief||item.title,note:JSON.stringify(item.evidence),keyword:item.target_queries.join(', '),topic_id:item.topic_id},ctx).id
    ctx.db.update('growth_items',item.id,{landing_id:id,recommendation:'landing',status:'doing'});return {id,task:'landing-page',input:{id,growth_item_id:item.id}}
  }
  const topic=item.topic_id&&ctx.db.get('topics',item.topic_id)
  if(topic)ctx.db.update('topics',topic.id,{origins:originsJson(parse<any[]>(topic.origins,[]),item.evidence),growth_item_id:item.id})
  const id=topic?.id||ctx.db.insert('topics',{title:item.title,angle:item.brief||item.why,source:'growth',status:'idea',workspace:'website',content_type:'article',keywords:item.target_queries.join(', '),origins:originsJson(item.evidence),growth_item_id:item.id,created_at:now()}).id
  ctx.db.update('growth_items',item.id,{topic_id:id,recommendation:'article',status:'doing'});return {id,view:'website-content',params:{topic:id}}
}
export function rebuild(_: {},ctx:any){scan({},ctx);return choose({},ctx)}
