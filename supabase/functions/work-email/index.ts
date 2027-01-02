import {createClient} from 'npm:@supabase/supabase-js@2';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Cache-Control':'no-store'};
const reply=(message:string,ok=false)=>Response.json({message,ok},{headers});
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers});
  try{
    const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if(!token || req.method!=='POST')return reply('Please sign in.');
    const {data:{user}}=await db.auth.getUser(token);
    if(!user?.email_confirmed_at)return reply('Please verify your account first.');
    const {email,code}=await req.json();
    if(typeof email!=='string'||email.length>254)return reply('Check your email address.');
    const mail=email.trim().toLowerCase();
    if(!/^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(mail) ||
      /@(gmail|googlemail|yahoo|outlook|hotmail|icloud|live|protonmail|proton|aol|rediffmail)\./.test(mail))
      return reply('Use an organisation or professional email address.');
    const sending=code===undefined;
    if(!sending && (typeof code!=='string'||!/^\d{6}$/.test(code)))return reply('Enter six digits.');
    const key=Deno.env.get('WORK_CODE_SECRET'),api=Deno.env.get('RESEND_API_KEY'),from=Deno.env.get('WORK_EMAIL_FROM');
    if(!key||!api||!from)return reply('Work verification is not configured yet.');
    const pin=sending?String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0'):code;
    const enc=new TextEncoder();
    const hmac=await crypto.subtle.importKey('raw',enc.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const proof=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',hmac,enc.encode(JSON.stringify([user.id,mail,pin]))))));
    const {data,error}=await db.rpc('work_challenge',{uid:user.id,mail,proof,send_new:sending});
    if(error)throw error;
    if(!data)return reply(sending?'Wait a minute. Maximum five requests per hour.':'Incorrect or expired code. Check the address or request a new code.');
    if(!sending)return reply('Work email verified.',true);
    const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+api,'Content-Type':'application/json'},
      body:JSON.stringify({from,to:[mail],subject:'Verify your work email for PeerSetu',text:'Your PeerSetu work verification code is '+pin+'. It expires in 10 minutes. Never share it. If you did not request it, ignore this message.'})});
    if(!result.ok)throw Error();
    return reply('Enter the code sent to your work inbox. It expires in 10 minutes.',true);
  }catch{return reply('Unable to verify right now. Try again in a minute.');}
});
