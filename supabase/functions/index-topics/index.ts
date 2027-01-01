import {createClient} from 'npm:@supabase/supabase-js@2';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

// Maintenance endpoint for small batches of approved names only. Never accept client-supplied vectors.
const model=new Supabase.ai.Session('gte-small');
Deno.serve(async req=>{
  const key=Deno.env.get('TOPIC_INDEX_SECRET');
  const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const admin=service && req.headers.get('Authorization')==='Bearer '+service;
  if (req.method!=='POST' || (!admin && (!key || req.headers.get('x-topic-index-secret')!==key)))
    return new Response(null,{status:403});
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  let processed=0;
  const deadline=Date.now()+40000;
  while (Date.now()<deadline && processed<350) {
    const {data,error}=await db.rpc('topics_to_index');
    if (error) return new Response(null,{status:503});
    for (const {name} of data) {
      const vector=Array.from(await model.run(name,{mean_pool:true,normalize:true}) as number[]);
      const {error:failed}=await db.rpc('store_topic_vector',{topic:name,embedding:vector});
      if (failed) return new Response(null,{status:503});
      processed++;
    }
    if (data.length<5) break;
  }
  return Response.json({processed});
});
