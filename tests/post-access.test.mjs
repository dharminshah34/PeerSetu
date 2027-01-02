import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccessCheck } from '../src/post-access.mjs';

function fixture(read) {
  const state = {user:{id:'me'},posts:[
    {id:1,author_id:'me',audience:'peers'},
    {id:2,author_id:'other',audience:'peers'},
    {id:3,author_id:'other',audience:'everyone'}
  ]};
  const client = {
    from(table){assert.equal(table,'posts');return this;},
    select(fields){assert.equal(fields,'id');return this;},
    in(field,ids){return read(ids);}
  };
  const check = createAccessCheck(state,client,ids=>{
    state.posts=state.posts.filter(p=>!ids.has(String(p.id)));
  });
  return {state,check,remaining:()=>state.posts.map(p=>p.id)};
}

test('background check removes revoked peer posts and keeps own and public posts',async()=>{
  let requested;
  const f=fixture(ids=>{requested=ids;return {data:[]};});
  await f.check();
  assert.deepEqual(requested,[2]);
  assert.deepEqual(f.remaining(),[1,3]);
});
test('links check even previously public posts and keep authorised discussions',async()=>{
  const f=fixture(()=>({data:[{id:2}]}));
  await f.check('2');
  await f.check('3');
  assert.deepEqual(f.remaining(),[1,2]);
});
test('unconfirmed access hides the cached discussion',async()=>{
  for(const read of [()=>({error:true}),async()=>{throw Error('offline');}]){
    const f=fixture(read);
    await f.check('2');
    assert.deepEqual(f.remaining(),[1,3]);
  }
});
test('an old response cannot remove posts from another account',async()=>{
  const f=fixture(()=>({data:[]}));
  const pending=f.check();
  f.state.user={id:'other'};
  await pending;
  assert.deepEqual(f.remaining(),[1,2,3]);
});
