const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs');
const sql = fs.readFileSync('supabase/migrations/20261205160000_alerts_decisions_only_sql222.sql', 'utf8');
const hot = fs.readFileSync('supabase/functions/whatsapp-owner-hot-alert/index.ts', 'utf8');
test('R174 auto-run cron is switched off', () => { assert.match(sql, /cron\.alter_job\(j\.jobid, active := false\)[\s\S]{0,80}alert_reply_resume_tick/); });
test('routine chats are skipped for 4h, decisions still alert', () => {
  assert.match(sql, /r\.mins < 240 AND NOT crm_repair_private\.needs_ahmed_decision/);
  assert.match(sql, /'queued_for_claude', true/);
  for (const w of ['تفاوض', 'مشتري جاد', 'دراسة سعر', 'عمول', 'السعر النهائي', 'قانون']) assert.ok(sql.includes(w), w);
});
test('our queue lists handed-off or muted chats', () => { assert.match(sql, /FUNCTION crm_repair_private\.chats_waiting_us/); });
test('hot-alert ack no longer promises to act', () => { assert.doesNotMatch(hot, /أنفّذ كلامك/); assert.match(hot, /بعد ما تأكد نرسل لهم كلهم مرة وحدة/); });
