'use strict';
// SQL220 (5 Dec 2026): WhatsApp messages Meta refused stop counting as sent and become Maram tasks (send by hand from
// the Barka phone, Ahmed's card «مرام ترسلها بيدها»), without clashing with a chat that moved on.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const sql = fs.readFileSync('supabase/migrations/20261205140000_wa_undelivered_sql220.sql', 'utf8');
const once = fs.readFileSync('db/changes/220-wa-undelivered-oneoff.sql', 'utf8');
const ui = fs.readFileSync('crm-day-tasks.js', 'utf8');
const fn = (name) => { const a = sql.indexOf('FUNCTION crm_repair_private.' + name); assert(a >= 0, name); return sql.slice(a, sql.indexOf('END $$;', a)); };

test('the webhook stays untouched: the Meta error is read from the ledger by a trigger', () => {
  assert.match(sql, /ADD COLUMN IF NOT EXISTS delivery_error jsonb/);
  assert.match(fn('wa_status_error'), /whatsapp_webhook_events[\s\S]*statuses[\s\S]*s->>'status' = 'failed'/);
  assert.match(sql, /TRIGGER a10_delivery_error_capture BEFORE UPDATE OF delivery_status ON public\.whatsapp_messages/);
});

test('a refused message marks its queue row failed (not sent) and writes the error on visit follow-ups', () => {
  const f = fn('outbound_failed_followup');
  assert.match(f, /UPDATE public\.whatsapp_outreach_queue SET status = 'failed'[^;]*status = 'sent'/);
  assert.match(f, /UPDATE public\.whatsapp_visit_followups SET error = v_err/);
  assert.doesNotMatch(f, /whatsapp_visit_followups SET status/, 'visit follow-up status drives the steps: kept');
  assert.match(f, /v_code IN \('131049', '130472'\)/);
  assert.match(f, /NOT IN \('crm_reply_agent', 'whatsapp_business_app', 'crm'\)/);
  assert.match(f, /v_code = '131042'[^;]*wa_billing_alert/);
  assert.match(f, /EXCEPTION WHEN others/, 'never breaks the webhook update');
});

test('no clash (Ahmed «اهم شي ما يصير تضارب وخاصة اذا هو رسل قبل»)', () => {
  const f = fn('wa_manual_task');
  for (const k of ['archived_or_paused', 'client_wrote_after', 'reached_after', 'already_had_it', 'open_task', 'same_text_open']) assert(f.includes(`'${k}'`), k);
  assert.match(f, /source = 'wa_undelivered'/);
  assert.match(f, /https\?:\/\//, 'links are dropped: maps are given in the office');
  assert.match(f, /cffb3a2a-8412-4505-a2d2-a289c690a644/);
  assert.match(fn('maram_next_workday'), /IN \(5, 6\)/, 'Friday and Saturday are not her days');
  assert.match(fn('wa_undelivered_task'), /done_before/);
});

test('Maram sends it by hand (card 5 Dec), switchable', () => {
  assert.match(sql, /wa_undelivered_mode\(\) RETURNS text LANGUAGE sql IMMUTABLE AS \$\$ SELECT 'whatsapp'::text \$\$/);
  assert.match(ui, /it\.kind==='whatsapp'\?/);
});

test('templates: no second marketing template after a refusal; a client who said «ما تناسب» is asked why (Hamza)', () => {
  const g = fn('queue_template_guard');
  assert.match(g, /v_cat = 'MARKETING'/);
  assert.match(g, /template_blocked_manual/);
  assert.match(g, /refused_ask_reason/);
  assert.match(g, /now\(\) - interval '23 hours'/, 'inside the 24 h window free text goes, no guard');
  assert(g.includes("'liked_followup'") && g.includes("'financing_followup_ar_v1'"), 'paths that already move to Maram are left out');
  const re = new RegExp('(ما|مب|مو|مش|غير)\\s*(تناسب|يناسب|ناسب|مناسب)|قررنا\\s+\\S*\\s*ما\\s');
  assert(re.test('خلاص قررنا انها ما تناسبنا \nشكراً لك'));
  assert(re.test('الفيلا ما ناسبتني'));
  assert(!re.test('تمام مناسب'));
  assert.match(sql, /TRIGGER zz_template_guard BEFORE INSERT OR UPDATE OF status ON public\.whatsapp_outreach_queue/);
});

test('one-off backlog uses the same guards and spreads the old ones', () => {
  assert.match(once, /crm_repair_private\.wa_manual_task\(/);
  assert.match(once, /property_gone/);
  assert.match(once, /v_old_n \/ 12/);
});
