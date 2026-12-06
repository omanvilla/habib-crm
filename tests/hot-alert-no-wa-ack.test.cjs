'use strict';
// Rulebook 1.34 (Ahmed 6 Dec 2026): «حتى لو رسلت لك ريبلاي لا ترد علي، رد علي هنا بعدين». His Reply on a WhatsApp alert is read and
// acted on, but no confirmation goes back to him on WhatsApp: it is kept as an owner_reply_ack event for Claude.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-owner-hot-alert/index.ts'), 'utf8');
test('reply handler never sends the ack on WhatsApp', () => {
  assert.doesNotMatch(src, /metaText\([^;]*ack \+ heardLine/);
  assert.doesNotMatch(src, /metaText\([^;]*انحفظ الفيديو\$\{mb\}\./);
  assert.match(src, /await ackToClaude\(x, ack \+ heardLine\)/);
  assert.match(src, /action_type: "owner_reply_ack"[^}]*reason: "claude_only"/s);
});
// Rulebook 1.35 (Ahmed 6 Dec 2026): only essential alerts go to his WhatsApp; the rest wait for Claude (ahmed_digest)
test('only essential alerts reach WhatsApp', () => {
  const re = new RegExp(src.match(/export const ESSENTIAL_ALERT = \/(.+)\/;/)[1]);
  for (const k of ['hot:abc:1', 'coming_now:x', 'owner_question_ask:p:1', 'owner_question_ask:p:1:r', 'missed_call_away:x']) assert.ok(re.test(k), k);
  for (const k of ['waiting:c:1', 'shoot:1', 'viewing_notice:1', 'reply_audit_report:1', 'price_study_ready:1', 'field_20261206_1', 'takeover:1', '']) assert.ok(!re.test(k), k);
  assert.match(src, /reason: "claude_digest"/);
  assert.match(src, /digest: true, meta_message_id: null/);
  assert.match(src, /essential: true/);
});
