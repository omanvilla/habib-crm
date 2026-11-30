const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const path=require('path');
const f=fs.readFileSync(path.join(__dirname,'../db/changes/189-study-phone-echo-owner-only.forward.sql'),'utf8');
const r=fs.readFileSync(path.join(__dirname,'../db/changes/189-study-phone-echo-owner-only.rollback.sql'),'utf8');
const m=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261130200000_study_phone_echo_owner_only.sql'),'utf8');
test('SQL189: a study sent from the branch phone (echo) is owner-only like the system-sent study',()=>{
  assert.strictEqual(m,f,'the migration mirrors the forward file');
  assert(f.includes("md5(d) <> 'bda88c0a6f17bf197db6a5e8c37464f1'"),'refuses if the SQL146 trigger changed');
  assert(f.includes("policyname = 'whatsapp_messages_price_study_owner_only'"),'needs SQL188 first');
  const text=f.slice(f.indexOf('-- SQL189: a text echo'),f.indexOf('-- end SQL189 text'));
  assert(text.includes("NEW.message_type = 'text'")&&!text.includes('p.status')&&!text.includes('document'),'text echo: any study status, text only');
  const pdf=f.slice(f.indexOf("IF NEW.message_type = 'document' THEN  -- SQL189"),f.indexOf('-- end SQL189 pdf'));
  assert(pdf.includes("jsonb_build_object('price_study_echo', s.id)"),'PDF marked only inside the SQL146 loop (pending study)');
  assert(!/SET\s+channel_source/i.test(f),'channel_source stays');
  assert(f.includes("NOT coalesce(raw_payload ? 'price_study_echo', false)")&&f.includes("OR (SELECT public.my_role()) = 'owner'"));
  const bf=f.slice(f.lastIndexOf('UPDATE public.whatsapp_messages m'));
  assert(bf.includes("m2.message_type = 'text'")&&!bf.includes('application/pdf'),'backfill: text echoes only (the PDFs on record are contracts)');
  assert(r.includes("raw_payload - 'price_study_echo'")&&r.includes('-- end SQL189 pdf')&&r.includes('-- end SQL189 text'),'rollback undoes all');
});
