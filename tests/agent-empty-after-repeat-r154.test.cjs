'use strict';
// R154 (Ahmed 1 Dec 2026): a reply the repeat rule empties becomes a handoff, so the client is never left silent.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const block = idx.split('// <final-send-guard>')[1].split('// </final-send-guard>')[0]
  .replace(/export function/g, 'function').replace(/:\s*(any|string|number|boolean)(\[\])?/g, '').replace(/export const/g, 'const').replace(/new Set<string>\(/g, 'new Set(');
const finalSendGuard = new Function(`${block}; return finalSendGuard;`)();
const now = Date.parse('2026-12-01T05:49:00Z');
const details = 'للبيع فيلا جديدة في الرميس – بركاء\nالسعر: 64,000 ريال\nالمساحات: الأرض 300 م² | البناء 290 م²';
const rep = ['للبيع فيلا جديدة في الرميس – بركاء', 'المساحات: الأرض 300 م² | البناء 290 م²'];
const recent = [{ direction: 'outbound', body: details, message_timestamp: '2026-12-01T05:46:54Z' }];

test('R154 «وكيف الدفع» answered only with the details sent 2 minutes ago becomes a handoff (71507676)', () => {
  const out = finalSendGuard({ reply_messages: [...rep], action: 'none' }, recent, now, 'وكيف الدفع');
  assert.deepStrictEqual(out.reply_messages, []);
  assert.strictEqual(out.action, 'handoff');
  assert.match(out.handoff_reason, /^ما انرد: /);
  assert.match(out.handoff_reason, /وكيف الدفع/);
  assert.ok(out.final_guard.includes('empty_after_repeat'));
});
test('R154 a repeat with a new line left keeps the new line and no handoff', () => {
  const out = finalSendGuard({ reply_messages: [...rep, 'الشراء يكون كاش أو عن طريق البنك'], action: 'none' }, recent, now, 'وكيف الدفع');
  assert.deepStrictEqual(out.reply_messages, ['الشراء يكون كاش أو عن طريق البنك']);
  assert.strictEqual(out.action, 'none');
});
test('R154 a location going out is not turned into a handoff', () => {
  const out = finalSendGuard({ reply_messages: [...rep], action: 'send_location' }, recent, now, 'وين اللوكيشن');
  assert.strictEqual(out.action, 'send_location');
});
test('R154 an empty reply the model chose itself (no repeat) stays silent', () => {
  const out = finalSendGuard({ reply_messages: [], action: 'none' }, recent, now, 'شكرا');
  assert.strictEqual(out.action, 'none');
});
