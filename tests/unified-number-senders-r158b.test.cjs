'use strict';
// R158 part 2 (SQL201, Ahmed 3 Dec 2026 8:16 AM: «رقم موحد كامل … كل الاستفسارات تكون على رقم واحد»): nothing but the reply
// agent's one notice leaves the Muscat number. Queued rows move to the client's Barka chat; alerts to Ahmed leave from Barka.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const sql = read('db/changes/201-unified-number-senders.forward.sql');
const fn = (n) => read(`supabase/functions/${n}/index.ts`);

test('SQL201: the Barka chat, the row trigger on both queues, no transfer to Muscat, no destructive statement', () => {
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.crm_unified_conversation(p_conversation uuid)'));
  assert(sql.includes("IF c.route_key IS DISTINCT FROM 'muscat' THEN RETURN c.id; END IF;"));
  assert(sql.includes('ON CONFLICT (company_id, meta_phone_number_id, customer_wa_id) DO NOTHING'));
  assert.equal((sql.match(/CREATE OR REPLACE TRIGGER crm_unified_number_route BEFORE INSERT OR UPDATE OF route_key, conversation_id, status/g) || []).length, 2);
  assert(sql.includes('ON public.whatsapp_outreach_queue FOR EACH ROW') && sql.includes('ON public.whatsapp_visit_followups FOR EACH ROW'));
  assert(sql.includes("IF public.crm_unified_number_on() AND p_to_route = 'muscat' THEN RETURN jsonb_build_object('ok', false, 'reason', 'unified_number'); END IF;"));
  assert(sql.includes("IF public.crm_unified_number_on() AND q.route_key = 'muscat' THEN RETURN NULL; END IF;"));
  assert(sql.includes("NEW.status IN ('sent', 'skipped', 'failed', 'stopped', 'cancelled', 'rejected', 'done')"), 'history stays');
  assert(sql.includes("WHERE route_key = 'muscat' AND status = 'pending' AND kind <> 'branch_transfer'"), 'only rows waiting for review move');
  assert(!/\b(DROP|DELETE|TRUNCATE)\b/i.test(sql.replace(/--.*$/gm, '')));
  assert(/SELECT false/.test(read('db/changes/201-unified-number-senders.rollback.sql')));
});

test('owner alerts and the keep-alive leave from Barka only', () => {
  const s = fn('whatsapp-owner-hot-alert');
  assert(s.includes('const ALERT_ROUTE = "barka";'));
  assert(s.includes('routeKey = ALERT_ROUTE, text'), 'notify_owner ignores the caller route');
  assert(s.includes('.eq("route_key", ALERT_ROUTE);'), 'keep-alive on Barka only');
  assert(!s.includes('routeTokens(conv.company_id, conv.route_key)'), 'no alert from the chat route');
  assert(!s.includes('find((r: any) => r.route_key === conv.route_key)'));
});

test('price study: a Muscat owner gets the study from his Barka chat', () => {
  const s = fn('price-study');
  assert(s.includes('if (conv?.route_key === "muscat") {') && s.includes('db.rpc("crm_unified_conversation", { p_conversation: conv.id })'));
  assert(s.includes('for (const rk of ["barka"]) {'));
});

test('missed call on the Muscat line is answered from Barka; visit confirm and queue senders never use Muscat', () => {
  const m = fn('missed-call');
  assert(m.includes('const p: any = await unifyLine(p0);'));
  assert(m.includes('return { ...p, rang: p.line, line: UNIFIED_LINE,') && m.includes('mode: inWindow ? "text" : "template", send };'));
  assert(m.includes('اتصل على رقم ${LINE_AR[p.rang || p.line]'));
  const v = fn('whatsapp-visit-followup-auto');
  assert(v.includes('if (v.route_key === "muscat") { out.confirm_unified_skip'));
  assert(v.includes('if (q.route_key === "muscat") return "held_unified_number";') && v.includes('if (f.route_key === "muscat") return "held_unified_number";'));
  assert(fn('whatsapp-outreach').includes('    if (r.route_key === "muscat") continue;'));
  assert(fn('whatsapp-sold-notify').includes('    if (r.route_key === "muscat") continue;'));
});
