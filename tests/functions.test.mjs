import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';

test('offline server functions enforce user checks and handle sample results',async t=>{
  const original=globalThis.fetch;
  let handler, user=null, allowed=true, calls=0, indexed=0;
  const hooks=registerHooks({
    resolve(specifier,ctx,next) {
      if (specifier.startsWith('npm:')) return {shortCircuit:true,url:'data:text/javascript,export const createClient=()=>globalThis.mockDb'};
      if (specifier.startsWith('jsr:')) return {shortCircuit:true,url:'data:text/javascript,export {}'};
      return next(specifier,ctx);
    },
    load(url,ctx,next){
      if(url.endsWith('/index.ts')) return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8'))};
      return next(url,ctx);
    }
  });
  t.after(()=>{
    hooks.deregister();
    globalThis.fetch=original;
    for(const name of ['Deno','Supabase','mockDb']) delete globalThis[name];
  });
  globalThis.Deno={env:{get:name=>name==='SUPABASE_SERVICE_ROLE_KEY'?'mock-service':'offline'},serve:fn=>{handler=fn;}};
  globalThis.Supabase={ai:{Session:class {async run(){calls++;return Array(384).fill(0.05);}}}};
  globalThis.mockDb={auth:{getUser:async()=>({data:{user}})},rpc:async name=>{
    if(name==='take_topic_lookup')return {data:allowed};
    if(name==='similar_topics'||name==='topics_to_index')return {data:[{name:'Audit'}]};
    if(name==='store_topic_vector'){indexed++;return {};}
    throw Error('Unknown request');
  }};
  const send=(data,headers={Authorization:'Bearer offline'})=>handler(new Request('https://example.invalid/',{method:'POST',headers,body:JSON.stringify(data)}));
  await import('../supabase/functions/topic-match/index.ts');
  assert.equal((await send({name:'Check'})).status,401);
  user={id:'member'};
  allowed=false;
  assert.equal((await send({name:'Check'})).status,429);
  assert.equal(calls,0);
  allowed=true;
  assert.deepEqual(await (await send({name:'Check'})).json(),{matches:['Audit']});
  assert.equal(indexed,1);
  indexed=0;
  await import('../supabase/functions/index-topics/index.ts');
  assert.equal((await send({})).status,403);
  await send({},{'x-topic-index-secret':'offline'});
  assert.equal(indexed,1);
  await import('../supabase/functions/parse-cv/index.ts');
  let sent=0, quotaCalls=0;
  globalThis.fetch=async()=>{sent++;return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({educations:[{institution:'College',degree:'BCom'}]})}]}}]});};
  globalThis.mockDb.rpc=async(name,args)=>{
    assert.equal(name,'take_profile_import');
    assert.deepEqual(args,{member:'member'});
    quotaCalls++;
    return {data:allowed};
  };
  assert.equal((await send({pdfBase64:'invalid'})).status,400);
  const sample={pdfBase64:Buffer.from('%PDF-1.4').toString('base64')};
  assert.equal((await send(sample)).status,400);
  sample.consent=true;
  assert.equal((await send({...sample,pdfBase64:'invalid'})).status,400);
  assert.equal(quotaCalls,0);
  allowed=null;
  assert.equal((await send(sample)).status,503);
  allowed=false;
  assert.equal((await send(sample)).status,429);
  assert.equal(sent,0);
  allowed=true;
  const result=await (await send(sample)).json();
  assert.equal(sent,1);
  assert.equal(result.educations[0].degree,'BCom');
  user=null;
  assert.equal((await send(sample)).status,401);
});
