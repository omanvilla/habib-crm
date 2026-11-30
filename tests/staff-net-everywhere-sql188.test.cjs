// SQL188 (Ahmed 30 Nov 2026 «نعم»): owner net is locked from staff in the remaining places.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const f=fs.readFileSync('db/changes/188-staff-net-everywhere.forward.sql','utf8');
const m=fs.readFileSync('supabase/migrations/20261130190000_staff_net_everywhere.sql','utf8');
const rb=fs.readFileSync('db/changes/188-staff-net-everywhere.rollback.sql','utf8');
const chat=fs.readFileSync('crm-whatsapp-chat.js','utf8'),ui=fs.readFileSync('crm-price-studies.js','utf8'),ps=fs.readFileSync('supabase/functions/price-study/index.ts','utf8');
test('mirror and guard',()=>{assert.equal(f,m);assert(f.includes("'b0dd66d66f2ecdf3eb7d935efaba2701'"));});
test('owner message and owner report path for the owner only; staff storage skips owner.pdf too',()=>{
  assert(f.includes("case when public.my_role() = ''owner'' then s.owner_message end as owner_message,"));
  assert(f.includes("case when public.my_role() = ''owner'' then s.owner_report_path end as owner_report_path,"));
  assert(f.includes("name NOT ILIKE '%internal%.pdf' AND name NOT ILIKE '%owner%.pdf'"));
});
test('notes: copied first, then only our study figures removed; rollback restores',()=>{
  assert(f.indexOf('INSERT INTO crm_repair_private.owner_leads_notes_sql188')<f.indexOf('UPDATE public.owner_leads l SET notes'));
  assert(f.includes("REVOKE ALL ON crm_repair_private.owner_leads_notes_sql188 FROM PUBLIC, anon, authenticated;"));
  assert(rb.includes('UPDATE public.owner_leads l SET notes = b.notes'));
  assert(!ps.includes('والسعر العادل عندنا ${money(s.owner_net)} صافي'),'price-study stops writing the net into notes');
});
test('screen: staff see ••• in our outbound net messages, no phone send, no owner PDF',()=>{
  assert(chat.includes("r!=='owner'&&m&&m.direction==='outbound'&&/يوصلك|صافي/.test("));
  assert(chat.includes('linkify(state.edited||netMask(m,m.body))'));
  assert(ui.includes("+(isOwner()&&phoneable(i)?'<div class=\"cps-phone\">"));
});
test('review fixes: price-study messages owner-only by RLS, task notes stripped, wider regex, rollback notice',()=>{
  assert(f.includes("AS RESTRICTIVE FOR SELECT TO authenticated")&&f.includes("channel_source IS DISTINCT FROM 'crm_price_study' OR (SELECT public.my_role()) = 'owner'"));
  assert(f.includes('INSERT INTO crm_repair_private.tasks_notes_sql188')&&f.indexOf('INSERT INTO crm_repair_private.tasks_notes_sql188')<f.indexOf('UPDATE public.tasks t SET notes'));
  assert(f.includes('٬٫'));
  assert(rb.includes('DROP POLICY IF EXISTS whatsapp_messages_price_study_owner_only')&&rb.includes('RAISE NOTICE'));
  assert(!ps.includes('· صافي المالك ${money(s.owner_net)}'));
  assert(ui.includes("const holdText=k=>"));
});
