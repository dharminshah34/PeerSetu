import {createClient} from 'npm:@supabase/supabase-js@2';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

const url=Deno.env.get('SUPABASE_URL')!;
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Cache-Control':'no-store'};
const reply=(data:unknown={ok:false})=>Response.json(data,{headers});
const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const checks=()=>db.from('login_checks');
async function authRequest(path:string,body:unknown,member:string|null=null) {
  const {data}=await checks().insert({member,expires:new Date(Date.now()+30000).toISOString()}).select('id').single();
  if (!data) throw Error();
  try {
    const res=await fetch(url+'/auth/v1/'+path,{
      method:'POST',redirect:'error',headers:{apikey:Deno.env.get('SUPABASE_ANON_KEY')!,
        'Content-Type':'application/json','User-Agent':'PeerSetu/'+data.id},
      body:JSON.stringify(body)
    });
    if (!res.ok) return null;
    const tokens=await res.json();
    // Fail closed if the hook did not consume this request's proof.
    const {data:unused,error}=await checks().select('id').eq('id',data.id);
    return !error && unused?.length===0 ? tokens : null;
  } finally { await checks().delete().eq('id',data.id); }
}

Deno.serve(async req=>{
  if (req.method==='OPTIONS') return new Response(null,{headers});
  if (req.method!=='POST') return reply();
  try {
    const {email,password,challenge,code}=await req.json();
    if (typeof challenge==='string' && typeof code==='string' && /^\d{6}$/.test(code)) {
      const {data:address}=await db.rpc('take_login_attempt',{ticket:challenge});
      if (!address) return reply();
      const {data:row}=await checks().select('member').eq('id',challenge).single();
      if (!row) return reply();
      const session=await authRequest('verify',{email:address,token:code,type:'email'},row.member);
      if (session?.user?.id!==row.member) return reply();
      const {data:used}=await checks().delete().eq('id',challenge).gt('expires',new Date().toISOString()).select('id').single();
      if (!used) return reply();
      return reply({access_token:session.access_token,refresh_token:session.refresh_token});
    }
    if (typeof email!=='string'||typeof password!=='string'||!password||email.length>320||password.length>1024) return reply();
    const session=await authRequest('token?grant_type=password',{email,password});
    if (!session?.user?.email_confirmed_at) return reply();
    const member=session.user.id, address=session.user.email;
    const {error:logout}=await db.auth.admin.signOut(session.access_token,'local');
    if (logout) return reply();
    await checks().delete().lt('expires',new Date(Date.now()-600000).toISOString());
    const {error}=await db.auth.signInWithOtp({email:address,options:{shouldCreateUser:false}});
    if (error) return reply();
    const {data}=await checks().insert({member,email:address}).select('id').single();
    return data ? reply({challenge:data.id}) : reply();
  } catch { return reply(); }
});
