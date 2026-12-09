import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
async function source(path,prefix='') {const s=fs.readFileSync(new URL('../../core/features/'+path,import.meta.url),'utf8').replace(/^import .*$/gm,'');return import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(prefix+'\n'+s)).toString('base64'))}
const gsc=await source('websites/local/_gsc.ts')
globalThis.phase2Ctr=gsc.expectedCtr
const g=await source('plan/local/growth.ts',`const L=(ctx,zh,en)=>en;const expectedCtr=globalThis.phase2Ctr; const originsJson=(...lists)=>JSON.stringify(lists.flat()); const createLanding=(x,ctx)=>ctx.db.insert('landing_pages',x);`)
globalThis.phase2Growth=g
const hooks=await source('websites/local/_growth_review.ts')
globalThis.phase2Hooks=hooks
const b=await source('plan/local/batch.ts',`const {all,list,parse}=globalThis.phase2Growth;const L=(ctx,zh,en)=>en;const trackChange=(ctx,c)=>ctx.db.insert('site_changes',c);const auditRun=async()=>({preview:false,found:[]});`)
function context(seed={}) {let n=0;const tables=structuredClone(seed);return {tables,chat_id:'chat-1',log(){},progress(){},step(){},html:s=>({text:()=>s}),db:{query(t,{where={},limit=1000,cursor=''}={}){let rows=(tables[t]||[]).filter(r=>Object.entries(where).every(([k,v])=>r[k]===v));const offset=Number(cursor)||0;return {list:rows.slice(offset,offset+limit),next_cursor:rows.length>offset+limit?String(offset+limit):''}},get:(t,id)=>(tables[t]||[]).find(r=>r.id===id),insert(t,r){const row={id:'new-'+(++n),...r};(tables[t]??=[]).push(row);return row},update(t,id,p){const row=this.get(t,id);assert.ok(row,`${t}/${id}`);Object.assign(row,p);return row},delete(t,id){tables[t]=tables[t].filter(r=>r.id!==id)}}}}
const keyword=(id,theme='chairs')=>({id,keyword:id,cluster:theme,bucket:'open',status:'idea',channel_id:'site'})
const lowCtr=(id)=>({id,key:id,kind:'low_ctr',channel_id:'site',status:'pending',week:g.weekOf(),active_signal:true})

test('draft and preview are one step: preview right after save, selection keeps the preview',()=>{
  const ctx=context({growth_items:[lowCtr('a'),lowCtr('b')]})
  const batch=b.save({kind:'low_ctr',summary:'s',rows:['a','b'].map(id=>({id,before:'x',after:'y',reason:'z'}))},ctx)
  b.preview({id:batch.id,url:'https://preview.site/'},ctx)
  assert.equal(ctx.tables.growth_batches[0].status,'preview')
  b.select({id:batch.id,ids:['a']},ctx)
  assert.equal(ctx.tables.growth_batches[0].status,'preview')
  assert.equal(ctx.tables.growth_batches[0].preview_url,'https://preview.site/')
  assert.deepEqual(JSON.parse(ctx.tables.growth_batches[0].selected_ids),['a'])
})
test('preview only from the original conversation; editing the draft clears preview and selection',()=>{
  const ctx=context({growth_items:[lowCtr('a')]})
  const batch=b.save({kind:'low_ctr',summary:'s',rows:[{id:'a',before:'x',after:'y',reason:'z'}]},ctx)
  ctx.chat_id='other'
  assert.throws(()=>b.preview({id:batch.id,url:'https://preview.site/'},ctx),/original/)
  ctx.chat_id='chat-1'
  b.preview({id:batch.id,url:'https://preview.site/'},ctx);b.select({id:batch.id,ids:['a']},ctx)
  b.save({id:batch.id,kind:'low_ctr',summary:'s2',rows:[{id:'a',before:'x',after:'y2',reason:'z'}]},ctx)
  assert.equal(ctx.tables.growth_batches[0].status,'draft');assert.equal(ctx.tables.growth_batches[0].preview_url,'');assert.equal(ctx.tables.growth_batches[0].selected_ids,'[]')
})
test('publishing still needs a selection on top of the preview',async()=>{
  const ctx=context({channels:[{id:'site',live_url:'https://site'}],growth_items:[lowCtr('a')]})
  const batch=b.save({kind:'low_ctr',summary:'s',rows:[{id:'a',before:'x',after:'y',reason:'z'}]},ctx)
  b.preview({id:batch.id,url:'https://preview.site/'},ctx)
  await assert.rejects(b.verifyLive({id:batch.id,checks:[]},ctx),/exactly/)
})
