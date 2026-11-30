// SQL187 (Ahmed 30 Nov 6:18 PM «نعم»): the agent sends the bank-waiting buyer one WhatsApp a week; Maram calls only if he did not answer.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const f=fs.readFileSync('db/changes/187-bank-followup-agent.forward.sql','utf8');
const m=fs.readFileSync('supabase/migrations/20261130180000_bank_followup_agent.sql','utf8');
const rb=fs.readFileSync('db/changes/187-bank-followup-agent.rollback.sql','utf8');
test('migration copy equals the change file',()=>assert.equal(f,m));
test('refuses when reserved_followups moved since SQL185',()=>assert(f.includes("'72b0c7842ded2cd7e24114224c81c9b5'")));
test('one approved template, weekly, property_id NULL so weekly rows never collide',()=>{
  assert(f.includes("v_tpl constant text := 'financing_followup_ar_v1'"));
  assert(f.includes("VALUES (co.id, 'bank_followup', NULL,"));
  assert(f.includes("q.created_at > now() - interval '7 days')"));
  assert(f.includes("(f.last_contact_at IS NULL OR f.last_contact_at < now() - interval '7 days')"),'he wrote or we spoke that week: nothing');
});
test('no WhatsApp to a muted / held chat, after 2 unanswered (#43) or without the template: skipped, Maram calls',()=>{
  for(const k of ['chat_muted_or_handoff','chat_held','two_unanswered','no_template','client_paused_or_ignored','stale']) assert(f.includes(`'${k}'`),k);
  assert(f.includes("when b.status in ('skipped', 'failed') then true"));
});
test('Maram only after 2 days without an answer; nothing while the agent message is due',()=>{
  assert(f.includes("when b.status = 'sent' then b.sent_at < now() - interval '2 days'"));
  assert(f.includes('else r.due and c.id is null end'));
  assert(f.includes("'whatsapp_unanswered'"));
});
test('hours and service-only grants',()=>{
  assert(f.includes("v_hour < 9 OR v_hour >= 20 OR v_dow = 5"));
  assert(f.includes("REVOKE ALL ON FUNCTION crm_repair_private.bank_followup_tick(boolean) FROM PUBLIC, anon, authenticated;"));
  assert(f.includes("REVOKE ALL ON FUNCTION crm_repair_private.reserved_followups_raw(uuid) FROM PUBLIC, anon, authenticated;"));
});
test('rollback restores SQL185 and drops the new pieces',()=>{
  assert(rb.includes("cron.unschedule")&&rb.includes('DROP FUNCTION IF EXISTS crm_repair_private.bank_followup_tick(boolean);')&&rb.includes('DROP FUNCTION IF EXISTS crm_repair_private.reserved_followups_raw(uuid);'));
  assert(rb.includes("then 7 else 2 end"));
});
test('review fixes: #43 counts every kind, waits after another message, rollback stops waiting rows',()=>{
  assert(f.includes("q.sent_at > greatest(coalesce(c.last_inbound_at, '-infinity'), coalesce(f.last_contact_at, '-infinity'))) AS unanswered"));
  assert(f.includes('CONTINUE WHEN r.conv IS NULL OR r.other_recent;'));
  assert(rb.includes("reason = 'rolled_back' WHERE kind = 'bank_followup'"));
});
