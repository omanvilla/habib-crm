// SQL185 (Ahmed 30 Nov 2026): rulebook 5.1ب, 4.2/4.2ب, 6.3ب-د, 6.6, 6.10
const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const fwd=read('db/changes/185-rulebook-decisions.forward.sql'),back=read('db/changes/185-rulebook-decisions.rollback.sql');
const fn=read('supabase/functions/price-study/index.ts'),ui=read('crm-price-studies.js'),dt=read('crm-day-tasks.js'),ol=read('crm-owner-leads.js'),index=read('index.html');
test('the hold lives in the database: no status sent / waiting_owner, and «sending» only with the marker',()=>{
  assert(fwd.includes("if new.status = 'sending' and new.send_error is not distinct from 'internal_check' then return new; end if;"));
  assert(fwd.includes("raise exception 'price_study_internal_only:%'"));
  assert(fwd.includes('CREATE TRIGGER crm_price_study_internal_guard BEFORE UPDATE OF status ON public.owner_price_studies'));
  assert(fwd.includes("IF why IS NOT NULL THEN RAISE EXCEPTION 'internal_only_study'"),'«تم الإرسال» refused');
  assert(fwd.includes('GRANT EXECUTE ON FUNCTION public.crm_price_study_internal_reason(uuid) TO service_role;'));
  assert(!/GRANT EXECUTE ON FUNCTION public\.crm_price_study_internal_reason\(uuid\) TO (authenticated|anon)/.test(fwd));
  assert(back.includes('DROP TRIGGER IF EXISTS crm_price_study_internal_guard'));
});
test('«we went to him» is read from the chat itself (Maram\'s line, our first message, a call before his first message)',()=>{
  assert(fwd.includes("m.body ilike '%معاك مرام تواصلت%'"));
  assert(fwd.includes("m.direction = 'outbound' and m.actor_type = 'human' from public.whatsapp_messages m"));
  assert(fwd.includes("a.after_data ->> 'call_kind' in ('owner', 'advertiser')"));
  assert(fwd.includes("and a.occurred_at < (select min(m.message_timestamp)"),'a call-back after he wrote does not count');
  assert(!fwd.includes("now()) + interval '1 day'"));
});
test('price-study asks before claiming and keeps office / broker studies inside, never «السعر أعلى من السوق»',()=>{
  const send=fn.slice(fn.indexOf('async function sendStudy'),fn.indexOf('async function keptInternal'));
  assert(send.indexOf('crm_price_study_internal_reason')<send.indexOf('status: "sending"'));
  assert(send.includes('if (internal === "broker") return await keptInternal(s, conv, lead, property, ask, "broker");'));
  assert(send.indexOf('internal === "office"')<send.indexOf('metaSend'));
  assert(!send.includes('s.office_outreach ? "high"'));
});
test('the screen hides the phone buttons and the owner message for these studies',()=>{
  assert(ui.includes("const phoneable=i=>['awaiting_approval','approved','waiting_owner','send_failed'].includes(i.status)&&!internal(i);"));
  assert(ui.includes("(internal(i)||!isOwner()?'':'<label class=\"cps-label\">الرسالة اللي توصل المالك'"),'SQL188: and for staff');
  assert(/crm-price-studies\.js\?v=20261129-net188/.test(index));
});
test('owner or broker, and the broker\'s sign (every broker)',()=>{
  assert(fwd.includes("CHECK (party_kind IN ('owner', 'broker', 'unknown'))"));
  assert(fwd.includes('broker_sign_down_at timestamptz'));
  assert(fwd.includes("if new.kind = 'owner' and new.result_key = 'broker' and new.status = 'done'"));
  assert(fwd.includes("raise exception 'owner_only_party_fields'"),'staff cannot loosen who he is');
  assert(ol.includes("نزّل لوحته من العقار")&&ol.includes("party_kind,reach_source,broker_sign_down_at"));
});
test('no fixed 10 calls from 1 Dec: the day\'s target is the owner calls in that person\'s list',()=>{
  assert(fwd.includes("WHEN p_day < date '2026-12-01' THEN 10"));
  assert(fwd.includes("AND t.task_date = p_day AND t.kind IN ('call', 'owner', 'booking')"));
  assert(fwd.includes("'''daily_target'', null, ''target_rule'', ''day_list'','"));
});
test('every task has an estimated time and a planned clock time from 8:00',()=>{
  assert(fwd.includes("'est_minutes', coalesce(t.est_minutes, CASE WHEN t.kind IN ('call', 'owner', 'booking') THEN 5 END))"));
  assert(dt.includes('const DAY_START=8*60;'));
  assert(dt.includes('لا تكتبين له واتساب بيدك'),'help no longer tells her to send WhatsApp by hand');
  assert(!dt.includes('اضغطي «💬 افتحي الواتساب بالرسالة» وأرسليها'));
});
test('reserved buyers waiting on the bank: once a week, none if he was in touch that week',()=>{
  assert(fwd.includes("case when d.bank_wait then 7 else 2 end"));
  assert(fwd.includes("and (d.bank_wait or coalesce(t.result_key, '') <> 'no_answer')"),'a weekly try counts for a bank-waiting buyer');
});
