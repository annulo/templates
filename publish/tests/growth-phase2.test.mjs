import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
async function source(path,prefix='') {const s=fs.readFileSync(new URL('../../core/features/'+path,import.meta.url),'utf8').replace(/^import .*$/gm,'');return import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(prefix+'\n'+s)).toString('base64'))}
const gsc=await source('websites/local/_gsc.ts')
globalThis.phase2Ctr=gsc.expectedCtr
const g=await source('plan/local/growth.ts',`const L=(ctx,zh,en)=>en;const expectedCtr=globalThis.phase2Ctr; const originsJson=(...lists)=>JSON.stringify(lists.flat()); const createLanding=(x,ctx)=>ctx.db.insert('landing_pages',x);const relinkGrowth=ctx=>globalThis.phase2Hooks?.relinkGrowth(ctx);`)
globalThis.phase2Growth=g
const hooks=await source('websites/local/_growth_review.ts')
globalThis.phase2Hooks=hooks
const b=await source('plan/local/batch.ts',`const {all,list,parse}=globalThis.phase2Growth;const L=(ctx,zh,en)=>en;const trackChange=(ctx,c)=>ctx.db.insert('site_changes',c);const auditRun=async()=>({preview:false,found:[]});`)
const w=await source('plan/local/weekly.ts',`const {scan,choose,board,all,weekOf}=globalThis.phase2Growth;const get=()=>({plan:null}); const audit=async(_,ctx)=>ctx.step('audit'),decay=async(_,ctx)=>ctx.step('decay'),keywords=async(_,ctx)=>ctx.step('keywords'),geo=async(_,ctx)=>ctx.step('geo');`)
function context(seed={}) {let n=0;const tables=structuredClone(seed);return {tables,chat_id:'chat-1',log(){},progress(){},step(){},html:s=>({text:()=>s}),db:{query(t,{where={},limit=1000,cursor=''}={}){let rows=(tables[t]||[]).filter(r=>Object.entries(where).every(([k,v])=>r[k]===v));const offset=Number(cursor)||0;return {list:rows.slice(offset,offset+limit),next_cursor:rows.length>offset+limit?String(offset+limit):''}},get:(t,id)=>(tables[t]||[]).find(r=>r.id===id),insert(t,r){const row={id:'new-'+(++n),...r};(tables[t]??=[]).push(row);return row},update(t,id,p){const row=this.get(t,id);assert.ok(row,`${t}/${id}`);Object.assign(row,p);return row},delete(t,id){tables[t]=tables[t].filter(r=>r.id!==id)}}}}
const keyword=(id,theme='chairs')=>({id,keyword:id,cluster:theme,bucket:'open',status:'idea',channel_id:'site'})
test('monthly upside uses previous period, not historic peak; unknown remains unknown',()=>{assert.equal(g.estimate('decay',{trend:'[100,30,10]',peak_clicks:100,clicks:10}),20*30/28);assert.equal(g.estimate('decay',{peak_clicks:100,clicks:10}),null);assert.equal(g.estimate('low_ctr',{impressions:100,clicks:1,position:10}),2*30/28);assert.equal(g.estimate('striking',{impressions:100,clicks:1}),2*30/28)})
test('critical always wins; unknown never outranks measured due to focus',()=>{const rows=[{key:'a',area:'content',estimated_clicks:null},{key:'b',estimated_clicks:100},{key:'c',critical:true,estimated_clicks:null}].sort((a,b)=>g.compare(a,b,'content'));assert.deepEqual(rows.map(r=>r.key),['c','b','a'])})
test('cluster + topic origins become one item with all evidence',()=>{const ctx=context({keywords:[keyword('k1'),keyword('k2')],topics:[{id:'t',source:'keyword',status:'idea',title:'A title',origins:'[{"type":"keyword","id":"k1"}]'}]});g.scan({},ctx);const items=g.list({},ctx).items;assert.equal(items.length,1);assert.equal(items[0].evidence.length,3);assert.equal(items[0].topic_id,'t');g.scan({},ctx);assert.equal(g.list({},ctx).items.length,1)})
test('same brand question across engines is one item and leads never enter growth',()=>{const ctx=context({geo_results:['a','b'].map(engine=>({id:engine,channel_id:'site',question_id:'q',question:'brand?',engine,user_report:'wrong',created_at:'2026-12-01'})),leads:[{id:'l',intent:'high',status:'new'}]});g.scan({},ctx);assert.equal(g.list({},ctx).items.length,1);assert.equal(g.list({},ctx).items[0].evidence.length,2)})
test('migration preserves old item IDs and active signal',()=>{const ctx=context({growth_items:[{id:'old',key:'low_ctr:https://site/a',status:'doing',chat_id:'c'}],search_pages:[{id:'s',page:'https://site/a',channel_id:'site',opportunity:'low_ctr',impressions:50,clicks:1,position:3}]});g.scan({},ctx);assert.equal(ctx.tables.growth_items.length,1);assert.equal(ctx.tables.growth_items[0].active_signal,true);assert.equal(ctx.tables.growth_items[0].chat_id,'c')})
test('rebuild does not endlessly replace completed work in same week',()=>{const ctx=context({keywords:Array.from({length:12},(_,i)=>keyword('k'+i,'theme'+i))});g.rebuild({},ctx);const first=g.board({},ctx);assert.equal(first.total,6);g.mark({id:first.items[0].id,status:'done'},ctx);g.rebuild({},ctx);assert.equal(g.board({},ctx).total,6)})
test('failed linked review returns original item once without a duplicate retry item',()=>{const ctx=context({growth_items:[{id:'g',key:'manual',status:'waiting',change_id:'c',batch_id:'b',week:g.weekOf(),manual:true}],site_changes:[{id:'c',growth_item_id:'g',status:'reviewed',verdict:'flat'}]});g.scan({},ctx);assert.equal(g.list({},ctx).items.length,1);assert.equal(g.board({},ctx).backlog.length,1);assert.equal(ctx.tables.growth_items[0].batch_id,'')})
test('bulk AI add keeps distinct questions distinct and deduplicates repeats',()=>{const ctx=context({geo_questions:[{id:'q1',question:'first'},{id:'q2',question:'second'}]});g.add({channel_id:'site',question_ids:['q1','q2']},ctx);g.add({channel_id:'site',question_ids:['q1']},ctx);assert.equal(g.board({},ctx).total,2)})
test('article conversion preserves origins and repeated click returns same topic',()=>{const ctx=context({keywords:[keyword('k')]});g.rebuild({},ctx);const id=g.board({},ctx).items[0].id;const a=g.toContent({id,format:'article'},ctx),again=g.toContent({id,format:'article'},ctx);assert.equal(a.id,again.id);assert.equal(JSON.parse(ctx.tables.topics[0].origins)[0].id,'k')})
test('batch requires same conversation and invalidates selection/preview on edits',()=>{const ctx=context({keywords:[keyword('k')]});g.rebuild({},ctx);const id=g.board({},ctx).items[0].id;const input={kind:'new_content',summary:'draft',rows:[{id,before:'before',after:'after',reason:'why'}]};const batch=b.save(input,ctx);b.select({id:batch.id,ids:[id]},ctx);b.preview({id:batch.id,url:'https://preview.site/a'},ctx);ctx.chat_id='other';assert.throws(()=>b.save({...input,id:batch.id},ctx),/original/);ctx.chat_id='chat-1';b.save({...input,id:batch.id},ctx);assert.equal(ctx.tables.growth_batches[0].status,'draft');assert.equal(ctx.tables.growth_batches[0].selected_ids,'[]');assert.equal(ctx.tables.growth_batches[0].preview_url,'')})
test('verification rejects missing preview, wrong production URL and incomplete checks',async()=>{const ctx=context({channels:[{id:'site',live_url:'https://site'}],growth_items:[{id:'g',key:'g',kind:'low_ctr',channel_id:'site',status:'doing'}]});const batch=b.save({kind:'low_ctr',summary:'',rows:[{id:'g',before:'a',after:'b',reason:'c'}]},ctx);await assert.rejects(b.verifyLive({id:batch.id,checks:[]},ctx),/Preview/);b.select({id:batch.id,ids:['g']},ctx);b.preview({id:batch.id,url:'https://preview/a'},ctx);await assert.rejects(b.verifyLive({id:batch.id,checks:[]},ctx),/exactly/);await assert.rejects(b.verifyLive({id:batch.id,checks:[{item_id:'g',url:'https://evil/a',contains:['x']}]},ctx),/production/)})
test('weekly chain is sequential, creates ready only with actionable items',async()=>{const ctx=context();const order=[];ctx.step=async n=>{order.push(n);return {}};const empty=await w.prepare({manual:true},ctx);assert.deepEqual(order,['audit','decay','keywords','geo']);assert.equal(empty.draft_ready,false);assert.equal(ctx.tables.growth_preparations[0].draft_at,'');ctx.tables.keywords=[keyword('k')];await w.prepare({manual:true},ctx);assert.equal(ctx.tables.growth_preparations[0].draft_status,'ready');assert.ok(ctx.tables.growth_preparations[0].draft_at)})
test('failed weekly source never arms task due',async()=>{const ctx=context({keywords:[keyword('k')]});ctx.step=async n=>{if(n==='keywords')throw Error('offline')};await assert.rejects(w.prepare({manual:true},ctx),/offline/);assert.equal(ctx.tables.growth_preparations[0].status,'failed');assert.equal(ctx.tables.growth_preparations[0].draft_at,'')})
test('article publishing attaches target terms to the originating growth item',()=>{const ctx=context({articles:[{id:'a',topic_id:'t'}],growth_items:[{id:'g',channel_id:'site',topic_id:'t',target_queries:'["chair"]',question_ids:'["q"]'}],site_changes:[{id:'c',channel_id:'site',ref_id:'a',kind:'article'}]});hooks.attachGrowth(ctx,ctx.tables.site_changes[0]);assert.equal(ctx.tables.growth_items[0].status,'waiting');assert.equal(ctx.tables.site_changes[0].growth_item_id,'g')})
test('citation discovery compares original question + engine + exact page, missing baseline remains unknown',()=>{const ctx=context({geo_results:[{question_id:'q',engine:'a',channel_id:'site',created_at:'2026-11-01',cited_urls:'[]'},{question_id:'q',engine:'a',channel_id:'site',created_at:'2026-11-20',cited_urls:'["https://site/page"]'},{question_id:'q',engine:'b',channel_id:'site',created_at:'2026-11-20',cited_urls:'["https://site/other"]'}]});const out=hooks.citationEvidence(ctx,{channel_id:'site',question_ids:'["q"]',live_at:'2026-11-10'},['https://site/page'],Date.parse('2026-12-01'));assert.equal(out[0].started,true);assert.equal(out[1].before,null);assert.equal(out[1].started,false)})
test('due tasks require API80, weekly default off, checkpoint enabled and no prompt/interval mixing',()=>{for(const [id,table,field] of [['weekly-draft','growth_preparations','draft_at'],['plan-checkpoint','growth_plans','checkpoint_at']]){const s=JSON.parse(fs.readFileSync(new URL(`../../core/features/plan/schedules/${id}.json`,import.meta.url)));assert.equal(s.task,id);assert.equal(s.due.table,table);assert.equal(s.due.field,field);assert.equal(s.off,id==='weekly-draft'?true:undefined);for(const k of ['every','at','jitter','prompt'])assert.equal(s[k],undefined)}})

test('new critical work enters a full week without evicting in-flight work',()=>{const ctx=context({growth_items:Array.from({length:8},(_,i)=>({id:'g'+i,key:'g'+i,week:g.weekOf(),status:i===0?'doing':'pending',active_signal:true,estimated_clicks:i})).concat([{id:'urgent',key:'urgent',kind:'technical',critical:true,status:'pending',active_signal:true}])});g.choose({},ctx);const board=g.board({},ctx);assert.equal(board.total,8);assert.equal(board.items[0].id,'urgent');assert.ok(board.items.some(i=>i.id==='g0'))})
test('partial source failure also prevents arming weekly draft',async()=>{const ctx=context({keywords:[keyword('k')]});ctx.step=async()=>({channels:[{error:'permission denied'}]});await assert.rejects(w.prepare({manual:true},ctx),/source checks failed/);assert.equal(ctx.tables.growth_preparations[0].draft_status,'pending')})

function previewFixture(ids){
  const ctx=context({channels:[{id:'site',live_url:'https://site.test'}],
    growth_items:ids.map(id=>({id,key:id,kind:'striking',channel_id:'site',page:'https://site.test/'+id,status:'pending',target_queries:'["table"]'}))})
  const {id}=b.save({kind:'striking',summary:'test',rows:ids.map(id=>({id,before:'Old title',after:'New content '+id,reason:'test'}))},ctx)
  const checks=ids.map(item_id=>({item_id,url:'https://site.test/'+item_id,contains:['New content '+item_id]}))
  const preview={id,url:'https://preview.test/a',checks}
  ctx.html=text=>({text:()=>text,find:()=>[]})
  return {ctx,id,preview}
}
test('external publish verifies per page, preserves remaining selection and never repeats tracking',async t=>{
  const {ctx,id,preview}=previewFixture(['a','b'])
  b.preview(preview,ctx)
  b.select({id,ids:['a','b']},ctx)
  ctx.chat_id=''
  let second=false
  t.mock.method(globalThis,'fetch',async url=>new Response(url.endsWith('/a')?'New content a':second?'New content b':'unrelated deployment'))
  assert.deepEqual(await b.syncLive({},ctx),{verified:1,pending:1,failed:0,missing:0})
  assert.equal(ctx.tables.growth_batches[0].status,'preview')
  assert.equal(ctx.tables.growth_batches[0].selected_ids,'["b"]')
  assert.equal(ctx.tables.site_changes[0].target_queries,'["table"]')
  assert.throws(()=>b.select({id,ids:['a']},ctx),/Invalid selection/)
  assert.equal((await b.syncLive({id},ctx)).verified,0)
  second=true
  assert.equal((await b.syncLive({},ctx)).verified,1)
  assert.equal(ctx.tables.growth_batches[0].status,'live')
  assert.equal(ctx.tables.site_changes.length,2)
  assert.equal((await b.syncLive({},ctx)).verified,0)
})
test('checks cannot be injected outside preview, follow redirects, or mark a changed draft',async t=>{
  const {ctx,id,preview}=previewFixture(['a'])
  assert.throws(()=>b.preview({...preview,checks:[{...preview.checks[0],url:'https://other.test/'}]},ctx),/production/)
  b.preview(preview,ctx)
  let redirect=true
  t.mock.method(globalThis,'fetch',async url=>{
    if(!redirect)ctx.tables.growth_batches[0]={...ctx.tables.growth_batches[0],rows:'[]'}
    return {ok:true,url:redirect?'https://site.test/wrong':url,text:async()=>'New content a'}
  })
  assert.equal((await b.syncLive({id},ctx)).failed,1)
  redirect=false
  assert.equal((await b.syncLive({id},ctx)).verified,0)
  assert.equal(ctx.tables.site_changes,undefined)
})
test('legacy preview needs both exact changed title and meta description',async t=>{
  const {ctx,id,preview}=previewFixture(['a','b'])
  b.preview({...preview,checks:undefined},ctx)
  const batch=ctx.tables.growth_batches[0],rows=JSON.parse(batch.rows)
  rows[0].after='标题：New product size guide；描述：Dimensions and pricing.；additional notes'
  batch.rows=JSON.stringify(rows)
  let description='Old description'
  ctx.html=()=>({text:()=>'',find:q=>q==='title'?[{text:'New product size guide'}]:[{attrs:{content:description}}]})
  t.mock.method(globalThis,'fetch',async()=>new Response(''))
  assert.deepEqual(await b.syncLive({id},ctx),{verified:0,pending:1,failed:0,missing:1})
  description='Dimensions and pricing.'
  assert.equal((await b.syncLive({id},ctx)).verified,1)
  assert.equal(ctx.tables.growth_items[1].status,'doing')
})
test('published article attaches a content item without a site and fills in the site',()=>{const ctx=context({articles:[{id:'a',topic_id:'t'}],growth_items:[{id:'g',key:'content::x',kind:'new_content',channel_id:'',status:'doing',topic_id:'t'},{id:'other',key:'content::y',kind:'new_content',channel_id:'',status:'pending',topic_id:'t2'}],site_changes:[{id:'c',kind:'article',ref_id:'a',channel_id:'site',status:'waiting'}]});hooks.attachGrowth(ctx,ctx.tables.site_changes[0]);assert.equal(ctx.tables.growth_items[0].status,'waiting');assert.equal(ctx.tables.growth_items[0].channel_id,'site');assert.equal(ctx.tables.site_changes[0].growth_item_id,'g');assert.equal(ctx.tables.growth_items[1].status,'pending')})
test('relink backfills a content item whose article went live earlier',()=>{const ctx=context({articles:[{id:'a',topic_id:'t'}],growth_items:[{id:'g',key:'content::x',kind:'new_content',channel_id:'',status:'doing',topic_id:'t',week:g.weekOf()}],site_changes:[{id:'c',kind:'article',ref_id:'a',channel_id:'site',status:'waiting'}]});g.board({},ctx);assert.equal(ctx.tables.growth_items[0].status,'waiting');assert.equal(ctx.tables.growth_items[0].change_id,'c');assert.equal(hooks.relinkGrowth(ctx),0)})
test('publishing from the page records the request and returns chosen and skipped titles for the chat message',()=>{const ctx=context({growth_items:[{id:'a',key:'a',kind:'striking',channel_id:'site',status:'doing',batch_id:'B',title:'Rank: page A'},{id:'b',key:'b',kind:'striking',channel_id:'site',status:'doing',batch_id:'B',title:'Rank: page B'}],growth_batches:[{id:'B',status:'preview',preview_url:'https://p.preview.x/',chat_id:'chat-9',item_ids:'["a","b"]',rows:'[{"id":"a"},{"id":"b"}]',selected_ids:'[]'}]});const r=b.select({id:'B',ids:['a']},ctx);assert.equal(r.chat_id,'chat-9');assert.equal(r.previewed,true);assert.deepEqual(r.chosen,['page A']);assert.deepEqual(r.skipped,['page B']);assert.ok(ctx.tables.growth_batches[0].publish_requested_at);assert.equal(ctx.tables.growth_batches[0].status,'preview')})
test('after verified publishing, unselected rows return to the to-do list and leave the batch',async()=>{const page='https://site/a';globalThis.fetch=async u=>({ok:true,url:String(u),text:async()=>'<p>brand new text here</p>'});const ctx=context({channels:[{id:'site',live_url:'https://site'}],growth_items:[{id:'a',key:'a',kind:'striking',channel_id:'site',status:'doing',batch_id:'B'},{id:'b',key:'b',kind:'striking',channel_id:'site',status:'doing',batch_id:'B'}],growth_batches:[{id:'B',status:'preview',preview_url:'https://p.preview.x/',chat_id:'chat-1',item_ids:'["a","b"]',rows:'[{"id":"a"},{"id":"b"}]',selected_ids:'["a"]'}]});ctx.html=s=>({find:()=>[],text:()=>s});const r=await b.verifyLive({id:'B',checks:[{item_id:'a',url:page,contains:['brand new text here']}]},ctx);assert.equal(r.returned,1);const it=ctx.tables.growth_items.find(i=>i.id==='b');assert.equal(it.status,'pending');assert.equal(it.batch_id,'');assert.equal(ctx.tables.growth_batches[0].status,'live')})
