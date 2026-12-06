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
  assert.equal((sql.match(/CREATE OR REPLACE TRIGGER unified_number_route BEFORE INSERT OR UPDATE OF route_key, conversation_id, status/g) || []).length, 2);
  assert(sql.includes('ON public.whatsapp_outreach_queue FOR EACH ROW') && sql.includes('ON public.whatsapp_visit_followups FOR EACH ROW'));
  assert(sql.includes("IF public.crm_unified_number_on() AND p_to_route = 'muscat' THEN RETURN jsonb_build_object('ok', false, 'reason', 'unified_number'); END IF;"));
  assert(sql.includes("IF public.crm_unified_number_on() AND q.route_key = 'muscat' THEN RETURN NULL; END IF;"));
  assert(sql.includes("NEW.status IN ('sent', 'skipped', 'failed', 'stopped', 'cancelled', 'rejected', 'done', 'superseded')"), 'history stays');
  assert(sql.includes("IF coalesce((to_jsonb(NEW)->>'dry_run')::boolean, false) THEN RETURN NEW; END IF;"), 'no Barka chat for a preview');
  assert(sql.includes("NEW.template_name := public.crm_visit_followup_template((to_jsonb(NEW)->>'step')::int, 'barka');"));
  assert('unified_number_route' > 'keep_review_decision', 'fires after keep_review_decision');
  assert(sql.includes("WHERE route_key = 'muscat' AND status = 'pending' AND kind <> 'branch_transfer'"), 'only rows waiting for review move');
  assert(!/\b(DROP|DELETE|TRUNCATE)\b/i.test(sql.replace(/--.*$/gm, '')));
  assert(/SELECT false/.test(read('db/changes/201-unified-number-senders.rollback.sql')));
});

// rulebook 1.21 (Ahmed 4 Dec, «رقم مسقط + زر صباحي»): Ahmed's alerts moved to the Muscat line, his internal number
test('owner alerts and the keep-alive leave from the one alert line (Muscat)', () => {
  const s = fn('whatsapp-owner-hot-alert');
  assert(s.includes('const ALERT_ROUTE = "muscat";'));
  assert(s.includes('queueOwnerAlert(') && s.includes('flushOwnerQueue('), 'alerts wait while the 24h window is closed');
  const nb = s.slice(s.indexOf('body?.action === "notify_owner"'), s.indexOf('body?.action === "notify_owner_batch"'));
  assert(nb.length > 0 && !nb.includes('body?.route_key') && nb.includes('sendOwnerAlert('), 'notify_owner ignores the caller route');
  assert(/async function sendOwnerAlert[\s\S]*?routeTokens\(companyId, ALERT_ROUTE\)/.test(s), 'alerts leave from the alert line');
  assert(s.includes('.eq("route_key", ALERT_ROUTE);'), 'keep-alive on the alert line only');
  assert(!s.includes('routeTokens(conv.company_id, conv.route_key)'), 'no alert from the chat route');
  assert(!s.includes('find((r: any) => r.route_key === conv.route_key)'));
});

test('price study: a Muscat owner gets the study from his Barka chat', () => {
  const s = fn('price-study');
  assert(s.includes('if (conv?.route_key === "muscat") {') && s.includes('db.rpc("crm_unified_conversation", { p_conversation: conv.id })'));
  assert(s.includes('for (const rk of ["barka"]) {'));
  assert(s.indexOf('db.rpc("crm_unified_conversation"') > s.indexOf('if (isBuilding(lead) && !(await inspected(s.task_id)))'), 'after the stays-inside checks');
  assert(s.includes('await db.from("owner_price_studies").update({ conversation_id: conv.id }).eq("id", s.id);'), 'the owner answer on Barka finds the study');
});

test('missed call on the Muscat line is answered from Barka; visit confirm and queue senders never use Muscat', () => {
  const m = fn('missed-call');
  assert(m.includes('const p: any = await unifyLine(p0);'));
  assert(m.includes('return { ...p, rang: p.line, line: UNIFIED_LINE,') && m.includes('mode: inWindow ? "text" : "template", send, unified_skip };'));
  assert(m.includes('اتصل على رقم ${LINE_AR[p.rang || p.line]'));
  // SQL225 / rulebook 1.21: Ahmed's alert goes through the alert line (notify_owner), never straight from a customer line
  assert(m.includes('db.rpc("crm_missed_call_alert_owner"') && !m.includes('async function alertOwner(p: any) {\n  const pf'), 'alert via the alert line');
  assert(m.includes('else if (p.unified_skip) { status = "skipped";'), 'the call record closes');
  const rs = fn('whatsapp-reply-send');
  assert(rs.includes('if (f.route_key === "muscat") return [{ ok: false, error: "unified_number" }, 409];'));
  assert(rs.includes('if (conv.route_key === "muscat" && !(draft.analysis || {}).muscat_unified)'));
  const v = fn('whatsapp-visit-followup-auto');
  assert(v.includes('if (v.route_key === "muscat") { out.confirm_unified_skip'));
  assert(v.includes('if (q.route_key === "muscat") return "held_unified_number";') && v.includes('if (f.route_key === "muscat") return "held_unified_number";'));
  assert(fn('whatsapp-outreach').includes('    if (r.route_key === "muscat") continue;'));
  assert(fn('whatsapp-sold-notify').includes('    if (r.route_key === "muscat") continue;'));
});
