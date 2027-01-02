import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validPassword} from '../src/password.mjs';

function form() {
  const nodes={}, calls=[];
  const el=id=>nodes[id]??={value:'',style:{},parentElement:{},classList:{add(){},remove(){}},focus(){},checkValidity:()=>true};
  const document={getElementById:el,querySelectorAll:()=>[]};
  const auth=new Proxy({}, {get:(_,key)=>async args=>{
    calls.push([key,args]);
    if(key==='verifyOtp')return args.token==='012345'?{data:{session:{user:{id:'new'}}}}:{error:true};
    return {data:{}};
  }});
  const source=readFileSync(new URL('../src/auth.mjs',import.meta.url),'utf8').replace(/^import .*$/gm,'').replace('export function','function');
  const init=Function('document','supabase','state','validPassword','createOnboarding','syncAdmin','location',source+';return initAuth')(
    document,{auth},{},validPassword,()=>({close(){},pending:id=>calls.push(['pending',id]),active:()=>false}),()=>new Promise(()=>{}),{origin:'https://example.org',pathname:'/'});
  const api=init({});
  return {el,api,calls,submit:()=>el('auth-step-credentials').onsubmit({preventDefault(){}})};
}

test('registration requests a code and only starts setup after verification',async()=>{
  const {el,api,calls,submit}=form();
  api.openAuthModal('signup');
  el('auth-email').value='person@example.org';
  el('auth-pass').value='Example123!';
  el('auth-name').value='Example';
  await submit();
  assert.equal(el('signup-code').parentElement.hidden,false);
  await el('resend-code').onclick();
  assert.deepEqual(calls[1],['resend',{type:'signup',email:'person@example.org'}]);
  el('signup-code').value='123456';
  await submit();
  assert.match(el('auth-status').textContent,/Invalid/);
  assert.equal(calls.length,3);
  el('signup-code').value='012345';
  void submit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.at(-1),['pending','new']);
});

test('ordinary login and password recovery skip registration codes',async()=>{
  const {el,api,calls,submit}=form();
  api.openAuthModal('signin');
  el('auth-email').value='person@example.org';
  el('auth-pass').value='Example123!';
  await submit();
  assert.equal(el('signup-code').parentElement.hidden,true);
  api.openAuthModal('forgot');
  await submit();
  assert.deepEqual(calls.map(c=>c[0]),['signInWithPassword','resetPasswordForEmail']);
});
