import {createClient} from 'npm:@supabase/supabase-js@2';
import {prompt,readSuggestions} from './reader.mjs';

const headers={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Cache-Control':'no-store'
};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
const maxBytes=5*1024*1024;
const maxEncoded=Math.ceil(maxBytes/3)*4;

Deno.serve(async req=>{
  if (req.method==='OPTIONS') return new Response(null,{headers});
  if (req.method!=='POST') return reply({},405);
  const auth=req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return reply({},401);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(auth.slice(7));
  if (error || !user || user.is_anonymous) return reply({},401);
  if (Number(req.headers.get('content-length'))>maxEncoded+1024) return reply({},413);
  const input=await req.json().catch(()=>null);
  if (input?.consent!==true) return reply({},400);
  const pdf=input.pdfBase64;
  if (typeof pdf!=='string' || pdf.length>maxEncoded || !pdf.startsWith('JVBERi0')) return reply({},400);
  try { if (atob(pdf).length>maxBytes) return reply({},413); }
  catch { return reply({},400); }
  const key=Deno.env.get('GEMINI_API_KEY');
  const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key || !serviceKey) return reply({},503);
  try {
    const admin=createClient(Deno.env.get('SUPABASE_URL')!,serviceKey,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const quota=await admin.rpc('take_profile_import',{member:user.id});
    if (quota.error || typeof quota.data!=='boolean') return reply({},503);
    if (!quota.data) return reply({},429);
  } catch { return reply({},503); }
  const payload=JSON.stringify({
    contents:[{parts:[{inline_data:{mime_type:'application/pdf',data:pdf}},{text:prompt}]}],
    generationConfig:{responseMimeType:'application/json'}
  });
  try {
    for (let attempt=0;attempt<2;attempt++) {
      const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',{
        method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},
        body:payload,signal:AbortSignal.timeout(35000)
      });
      if (attempt===0 && [429,503].includes(response.status)) {
        await response.body?.cancel();
        await new Promise(resolve=>setTimeout(resolve,1000));
        continue;
      }
      if (!response.ok) return reply({},502);
      const parts=(await response.json())?.candidates?.[0]?.content?.parts;
      return reply(readSuggestions(parts.map((part:{text?:string})=>part.text || '').join('')));
    }
  } catch { return reply({},502); }
  return reply({},503);
});
