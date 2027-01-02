import test from 'node:test';
import assert from 'node:assert/strict';
import {removeCompany} from '../src/remove-company.mjs';

const company={name:'Example',roles:['Intern','Manager'].map((role_title,i)=>({
  role_title,id:i+1,profile_id:'me',period:String(2020+i)
}))};
test('cancel and other accounts cannot remove roles',async()=>{
  assert.equal(await removeCompany(null,'me',company,()=>false),undefined);
  await assert.rejects(removeCompany(null,'other',company,()=>true),/Invalid/);
});
test('company confirmation lists roles and deletion only targets the selected IDs and owner',async()=>{
  const db={
    from(table){assert.equal(table,'profile_experiences');return this;},
    delete(){return this;},
    eq(k,v){assert.deepEqual([k,v],['profile_id','me']);return this;},
    in(k,v){assert.deepEqual([k,v],['id',[1,2]]);return this;},
    select(){return {data:company.roles};}
  };
  assert.match(await removeCompany(db,'me',company,text=>{
    assert.match(text,/Example and 2 roles.*Intern.*Manager/s);
    return true;
  }),/removed/);
});
