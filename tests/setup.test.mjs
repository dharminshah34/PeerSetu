import test from 'node:test';
import assert from 'node:assert/strict';
import {validPassword} from '../src/password.mjs';
import {libraryName,domainChoices} from '../src/catalog.mjs';
import {profilePath,resolveMember} from '../src/links.mjs';
import {prompt,readSuggestions} from '../supabase/functions/parse-cv/reader.mjs';
import {readFileSync} from 'node:fs';
import {subjects} from '../community.mjs';

test('new passwords require eight characters, a capital and a symbol',()=>{
  for(const bad of ['Abcdef!','abcdefg!','Abcdefgh','Abcdefg ']) assert.equal(validPassword(bad),false);
  assert.equal(validPassword('Abcdefg!'),true);
});
test('catalog normalizes case and whitespace, retaining punctuation',()=>{
  assert.equal(libraryName('  CONTENT    creator ',['Content Creator']),'Content Creator');
  assert.equal(libraryName('C++',[]),'C++');
  for(const bad of ['all','<test>','a','   ','a'.repeat(61)]) assert.equal(libraryName(bad,[]),'');
  assert.deepEqual(domainChoices([{tag:'Audit'},{tag:'Audit'}],['Retail']),['Audit','Retail']);
});
test('short links retain identity after renaming and never guess on collisions',()=>{
  const id='11223344-1234-4567-abcd-112233445566';
  const path=profilePath(id,'Test Person');
  assert.equal(path,'#people/test-person-112233441234');
  assert.equal(resolveMember(path.split('/')[1],{[id]:{full_name:'New name'}}),id);
  assert.equal(resolveMember(path.split('/')[1],{[id]:{},[id.slice(0,-1)+'7']:{}}),null);
  assert.equal(profilePath(id,'Test Person','saved'),path+'/saved');
});
test('reader requests and preserves education separately from professional roles',()=>{
  assert.match(prompt,/educations/);
  const school={institution:'State College',degree:'BCom',period:'2020 – 2023'};
  const raw=JSON.stringify({educations:[school,null],experiences:[],unexpected:'ignore'});
  assert.deepEqual(readSuggestions(raw).educations,[school]);
  assert.deepEqual(readSuggestions('{}').educations,[]);
  assert.throws(()=>readSuggestions('invalid'));
});
test('database topic seed matches the app catalog',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/202612280002_topic_matching.sql',import.meta.url),'utf8');
  for(const name of subjects) assert.ok(sql.includes("('"+name.replaceAll("'","''")+"')"),name);
});
