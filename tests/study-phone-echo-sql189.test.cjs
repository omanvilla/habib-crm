const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const path=require('path');
const f=fs.readFileSync(path.join(__dirname,'../db/changes/189-study-phone-echo-owner-only.forward.sql'),'utf8');
const r=fs.readFileSync(path.join(__dirname,'../db/changes/189-study-phone-echo-owner-only.rollback.sql'),'utf8');
const m=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261130200000_study_phone_echo_owner_only.sql'),'utf8');
test('SQL189: a study sent from the branch phone (echo) is owner-only like the system-sent study',()=>{
  assert.strictEqual(m,f,'the migration mirrors the forward file');
  assert(f.includes("md5(d) <> 'bda88c0a6f17bf197db6a5e8c37464f1'"),'refuses if the SQL146 trigger changed');
  assert(f.includes("policyname = 'whatsapp_messages_price_study_owner_only'"),'needs SQL188 first');
  assert(f.includes("jsonb_build_object('price_study_echo', x.id)"),'the trigger marks the echo');
  const mark=f.slice(f.indexOf('-- SQL189: mark the echo'),f.indexOf('$m$);'));
  assert(mark&&!mark.includes('p.status'),'the mark looks up the study in any status (PDF may close it before the text echo)');
  assert(!/SET\s+channel_source/i.test(f),'channel_source stays, so the other triggers and the agent see the same message');
  assert(f.includes("AS RESTRICTIVE FOR SELECT TO authenticated"));
  assert(f.includes("NOT coalesce(raw_payload ? 'price_study_echo', false)"),'marked rows hidden from staff');
  assert(f.includes("OR (SELECT public.my_role()) = 'owner'"),'the owner still sees them');
  assert(f.includes("NOT coalesce(m.raw_payload ? 'price_study_echo', false)"),'the backfill marks once');
  assert(r.includes("raw_payload - 'price_study_echo'")&&r.includes("channel_source IS DISTINCT FROM 'crm_price_study' OR"),'rollback undoes all three');
});
