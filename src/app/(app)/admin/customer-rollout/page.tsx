'use client';
import {useState} from 'react';
import { PageTitle } from "../_ui";
export default function CustomerRolloutPage(){
 const [result,setResult]=useState<Record<string,unknown>|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 async function request(stop=false){
  if(busy)return;
  const batchId=result?.batchId as string|undefined;
  if(stop&&(!batchId||!window.confirm('Stop this rollout permanently? Accepted applications cannot be recalled.')))return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/admin/customer-rollout',stop?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',batchId:batchId})}:{cache:'no-store'});
   const body=await response.json();if(!response.ok)throw Error(body.error??'Request failed');
   if(stop){const status=await fetch('/api/admin/customer-rollout',{cache:'no-store'});if(!status.ok)throw Error('Stopped; refresh status to verify');setResult(await status.json());}else setResult(body);
  }catch(e){setError(e instanceof Error?e.message:'Request failed');}finally{setBusy(false);}
 }
 return (
  <div className="adm-page adm-diagnostic-page">
    <PageTitle title="Customer rollout status" sub="This page cannot activate sending." />
    <section className="adm-card" aria-label="Rollout controls">
      <p className="adm-card-sub">Stop prevents further submissions at their next safety check; an already accepted application cannot be recalled.</p>
      <div className="adm-diagnostic-actions">
        <button type="button" disabled={busy} onClick={()=>request()} className="adm-btn primary">Read current status</button>
        <button type="button" disabled={busy||!result?.batchId||result?.stopped===true} onClick={()=>request(true)} className="adm-btn adm-diagnostic-write">Stop this batch</button>
      </div>
      {error&&<p role="alert">{error}</p>}
      {result&&<pre className="adm-db-json">{JSON.stringify(result,null,2)}</pre>}
    </section>
  </div>
 );
}
