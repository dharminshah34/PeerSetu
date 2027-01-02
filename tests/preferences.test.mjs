import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreferenceStore} from '../src/preference-store.mjs';

function device(rows){
  const local=new Map(), alerts=[];
  const db={offline:false,async rpc(name,{owner_id,legacy,changes}){
    assert.equal(name,'sync_feed_preferences');
    if(db.offline)throw Error('offline');
    const data=structuredClone({...legacy,...rows.get(owner_id),...changes});
    rows.set(owner_id,data);
    return {data};
  }};
  const storage=()=>({getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)});
  return {db,local,alerts,store:createPreferenceStore({db,storage,notify:id=>alerts.push(id)})};
}
test('old choices migrate once, stay private across logout and follow an account to another device',async()=>{
  const rows=new Map(),a=device(rows),b=device(rows);
  a.local.set('peersetu:feed:u',JSON.stringify({interests:['Excel'],mode:'My Peers'}));
  a.local.set('peersetu:hidden-questions:u','["q1"]');
  a.local.set('peersetu:dismissed:u','["p1"]');
  a.local.set('peersetu:unanswered:u','yes');
  const expected={mode:'My Peers',interests:['Excel'],hidden:['q1'],dismissed:['p1'],reminders:true};
  assert.deepEqual(await a.store.load('u'),expected);
  assert.equal(a.local.size,0);
  assert.deepEqual(await a.store.load(),{});
  assert.deepEqual(await a.store.load('other'),{});
  assert.deepEqual(await b.store.load('u'),expected);
  await b.store.save('u',{interests:[]});
  a.local.set('peersetu:feed:u','{"interests":["Old"]}');
  assert.deepEqual(await a.store.load('u'),{...expected,interests:[]});
});
test('rapid changes and another device editing a different setting are preserved',async()=>{
  const rows=new Map(),a=device(rows),b=device(rows);
  a.store.save('u',{interests:['A']});
  a.store.save('u',{interests:['B']});
  await a.store.flush();
  await b.store.save('u',{mode:'Trending'});
  await a.store.save('u',{hidden:['1']});
  assert.deepEqual(await b.store.load('u'),{mode:'Trending',interests:['B'],hidden:['1']});
});
test('offline edits retry for the same account only, guest preferences stay local',async()=>{
  const rows=new Map(),a=device(rows);
  a.store.save(undefined,{interests:['Guest']});
  a.db.offline=true;
  await a.store.save('u',{interests:['Excel']});
  assert.equal(rows.size,0);
  assert.deepEqual(a.alerts,['u']);
  a.db.offline=false;
  assert.deepEqual(await a.store.load('other'),{});
  assert.deepEqual(await a.store.load('u'),{interests:['Excel']});
  assert.deepEqual(await a.store.load(),{interests:['Guest']});
  assert.equal(a.local.has('peersetu:pending-preferences:u'),false);
});
