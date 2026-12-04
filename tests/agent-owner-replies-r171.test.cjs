'use strict';
// R171 (Ahmed 4 Dec 2026): Ahmed's Reply on an alert reaches the brain; long chats carry their start.
// R172: an owner offering his property is never asked «متى يناسبك تزور ؟» by the R130 promise guard.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs');
const idx = fs.readFileSync(require('node:path').join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
test('R171 Ahmed alert replies are read into the profile', () => {
  assert.match(idx, /from\("owner_alert_replies"\)\.select\("created_at,message_type,body,property_id"\)/);
  assert.match(idx, /كلام أحمد \(صاحب المكتب\) عن هذا العميل/);
  assert.match(idx, /لا تنقلها للعميل حرفياً ولا تقول «أحمد قال»/);
});
test('R171 a chat longer than 60 carries its older messages', () => {
  assert.match(idx, /if \(hd\.length >= 60\)/);
  assert.match(idx, /\.lt\("message_timestamp", hd\[hd\.length - 1\]\.message_timestamp\)/);
  assert.ok(idx.indexOf('...(olderTranscript ?') < idx.indexOf('"المحادثة (الأقدم أولاً، وآخر سطر هو اللي ترد عليه):"'));
});
test('R172 the promise guard skips owners', () => {
  assert.match(idx, /const offeringR172 = out\.category === "seller" \|\| out\.category === "landlord" \|\| !!out\.owner_offer;/);
  assert.match(idx, /&& !offeringR172 && texts\.some\(\(t\) => t\.length <= 200 && PROMISED_LOC\.test\(t\)\)/);
});
