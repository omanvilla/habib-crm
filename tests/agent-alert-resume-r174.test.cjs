'use strict';
// R174 / SQL221 (Ahmed 5 Dec 2026, Yousef Al-Nabhani alert): Ahmed's Reply on an alert (text or voice) is carried out at once.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const rd = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const idx = rd('supabase/functions/whatsapp-reply-agent/index.ts');
const hot = rd('supabase/functions/whatsapp-owner-hot-alert/index.ts');
const sql = rd('supabase/migrations/20261205150000_alert_reply_resume_sql221.sql');
test('voice reply on an alert is transcribed and echoed back', () => {
  assert.match(hot, /import \{ transcribeVoice \} from "\.\.\/_shared\/voice\.ts";/);
  assert.match(hot, /x\.message_type === "audio" && x\.media_id && !String\(x\.body \|\| ""\)\.trim\(\)/);
  assert.match(hot, /upd\.body = heard;/);
  assert.match(hot, /🎙 فهمت من الصوتية/);
});
test('the agent loads the alert and Ahmed\'s words only for its own conversation', () => {
  assert.match(idx, /String\(r0\.data\.conversation_id\) !== convId\) return null;/);
  assert.match(idx, /if \(body\?\.alert_reply_id\) alertResume = await loadAlertResume/);
});
test('an open handoff does not stop the alert run, a muted chat still does', () => {
  assert.match(idx, /if \(!review && hardHandoff && !alertResume\)/);
  assert.match(idx, /hold\.data === "negotiation" && !alertResume/);
  assert.match(idx, /if \(hold\.data === "muted"\) \{ await watch\(\); return fail\("agent_muted"\); \}/);
  assert.match(idx, /if \(conv\.agent_muted && !\(inline && body\?\.ignore_mute === true\)\)/);
});
test('the prompt carries the alert, his words and the limits', () => {
  assert.match(idx, /رد الحين على تنبيه وصله عن هذا العميل \(R174\)/);
  assert.match(idx, /لو قال إنه بيتواصل مع العميل بنفسه، أو لا ترد، أو كلامه مب واضح/);
  assert.match(idx, /لا سعر بيعة ولا صفقة حقيقية ثانية، لا مستندات ولا خرائط بالواتساب/);
});
test('only a handoff that waited for his answer is closed; R3 handoffs stay', () => {
  assert.match(idx, /alertResume && out\.action !== "handoff"[\s\S]{0,200}!\/\^\\s\*\(تفاوض\|مشتري جاد\|دراسة سعر\|اجتماع\)\\s\*:\//);
});
test('SQL221 tick: no send on a clash, Ahmed told the outcome', () => {
  for (const s of ["'client_wrote_after'", "'already_answered'", "'too_old'", "'muted'", "'no_words'"]) assert.ok(sql.includes(s), s);
  assert.match(sql, /HAVING max\(x\.created_at\) < now\(\) - interval '90 seconds'/);
  assert.match(sql, /'alert_reply_id', g\.last_id/);
  assert.match(sql, /✅ نفّذت ردك على تنبيه/);
  assert.match(sql, /⚠️ ما رسلت شي لـ/);
});
test('review 5 Dec: hard handoffs kept, rounds, client wrote after', () => {
  assert.match(idx, /&& !alertResume\?\.hard\) Object\.assign\(convPatch, \{ human_handoff_required: true,/);
  assert.match(idx, /out\.action === "handoff" && !alertResume\?\.hard && \(!conv\.human_handoff_required/);
  assert.match(idx, /return fail\("client_wrote_after"\)/);
  assert.match(idx, /\.eq\("resume_status", "called"\)/);
  assert.match(sql, /x\.linked_by = 'quote' OR x\.created_at <= g\.quote_at \+ interval '3 minutes'/);
  assert.match(sql, /ينتظر موافقتك في «ردود تنتظر موافقتك»/);
  assert.match(hot, /أنفّذ كلامك مع العميل وأقول لك وش أرسلت \(R174\)/);
});
test('R147 skipped on an alert run', () => { assert.match(idx, /if \(!redo && !ignored && !alertResume\) try \{\n      let fromIdx = 0;[\s\S]{0,300}r147Guard/); });
test('a cut reply on an alert run is held and shown to Ahmed', () => { assert.match(idx, /if \(alertResume && \(v\.stop \|\| v\.kept\.length < out\.reply_messages\.length\)\)/); assert.match(sql, /الفاحص قبل الإرسال شك في/); });
