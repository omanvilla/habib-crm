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
