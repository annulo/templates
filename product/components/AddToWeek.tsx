import { useEffect, useState, type ReactNode } from 'react'
import { runLocal } from '../lib/shuttle'
import { Button } from './ui'
import { tr } from '../lib/i18n'
let capability:Promise<boolean>|null=null
const hasGrowth=()=>capability??=(runLocal<{available:boolean}>('growthcap.get',{}).then(r=>r.available).catch(()=>false))
/** Optional plan module: creator retains its existing content workflow. */
export default function AddToWeek({input,fallback=null}:{input:Record<string,any>;fallback?:ReactNode}){
  const [available,setAvailable]=useState(false),[added,setAdded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  useEffect(()=>{hasGrowth().then(setAvailable).catch(()=>{})},[])
  if(!available)return <>{fallback}</>
  return <span className="inline-flex flex-col items-start"><Button size="sm" variant="ghost" disabled={busy||added} onClick={async()=>{setBusy(true);setError('');try{await runLocal('growth.add',input);setAdded(true)}catch(e:any){setError(e.message)}finally{setBusy(false)}}}>{tr(added?'console.added_week':'console.add_week')}</Button>{error&&<span role="alert" className="text-xs text-red-600">{error}</span>}</span>
}
