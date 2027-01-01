import { createClient } from 'npm:@supabase/supabase-js@2';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

const model = new Supabase.ai.Session('gte-small');
const headers = {
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Cache-Control':'no-store'
};
const reply = (data:unknown,status=200)=>Response.json(data,{status,headers});
const embed = async (text:string)=>Array.from(await model.run(text,{mean_pool:true,normalize:true}) as number[]);

Deno.serve(async req=>{
  if (req.method==='OPTIONS') return new Response(null,{headers});
  if (req.method!=='POST') return reply({},405);
  const auth=req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return reply({},401);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,
    {global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(auth.slice(7));
  if (error || !user || user.is_anonymous) return reply({},401);
  try {
    const body=await req.json();
    const name=typeof body.name==='string'?body.name.trim():'';
    if (name.length<2 || name.length>60 || /[<>|]/.test(name)) return reply({},400);
    const server=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const {data:allowed,error:limit}=await server.rpc('take_topic_lookup',{member:user.id});
    if (limit || !allowed) return reply({},429);
    const query=await embed(name);
    // Keep the index current as members add new subjects.
    const {data:pending}=await server.rpc('topics_to_index');
    if (pending?.length) {
      const topic=pending[0].name;
      await server.rpc('store_topic_vector',{topic,embedding:await embed(topic)});
    }
    const {data,error:matchError}=await server.rpc('similar_topics',{query_vector:query});
    if (matchError) throw matchError;
    return reply({matches:data.map((row:{name:string})=>row.name)});
  } catch { return reply({},503); }
});
