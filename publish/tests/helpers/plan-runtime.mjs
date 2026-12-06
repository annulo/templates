// Load deterministic functions without esbuild expanding runtime optional require() into every feature.
import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
async function source(path,prefix='') {
 const s=fs.readFileSync(new URL('../../../core/'+path,import.meta.url),'utf8').replace(/^import .*$/gm,'')
 return import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(prefix+'\n'+s)).toString('base64'))
}
const i18n=await source('local/_i18n.ts')
const social=await source('features/plan/local/_social.ts')
const gsc=await source('features/websites/local/_gsc.ts')
globalThis.planTestDeps={...i18n,...social,...gsc}
const growth=await source('features/plan/local/growth.ts',`const {L,expectedCtr}=globalThis.planTestDeps;const originsJson=JSON.stringify;const createLanding=()=>{throw Error('Not part of plan metrics tests')}`)
globalThis.planTestDeps.growthBoard=growth.board
const plan=await source('features/plan/local/plan.ts',`const {L,itemPosts,socialDigest,socialMetrics,growthBoard}=globalThis.planTestDeps`)
const backlinks=await source('features/plan/local/backlinks.ts',`const {L}=globalThis.planTestDeps;const profile=()=>({}), projectBrief=()=>({})`)
export {plan,backlinks,social}
