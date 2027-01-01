import test from 'node:test';
import assert from 'node:assert/strict';
import {createCodeLogin} from '../src/code-login.mjs';

test('only a verified response creates a browser session',async()=>{
  let sessions=0;
  const login=createCodeLogin({
    functions:{invoke:async(_, {body})=>({data:body.password?{challenge:'ticket'}:
      body.code==='012345' && body.challenge==='ticket'?{access_token:'a',refresh_token:'r'}:{ok:false}})},
    auth:{setSession:async()=>({data:{session:++sessions}})}
  });
  await login.start('person@example.invalid','example');
  await assert.rejects(login.finish('123'));
  await assert.rejects(login.finish('123456'));
  assert.equal(sessions,0);
  assert.equal(await login.finish('012345'),1);
  await assert.rejects(login.finish('012345'));
  assert.equal(sessions,1);
});

test('a cancelled request cannot restore the challenge',async()=>{
  const login=createCodeLogin({functions:{invoke:async()=>({data:{challenge:'ticket'}})}});
  const result=login.start('person@example.invalid','example');
  login.cancel();
  assert.equal(await result,false);
  await assert.rejects(login.finish('012345'));
});
