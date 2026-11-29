'use strict';
// R136 (Ahmed 29 Nov 2026): a buyer who visited and asks the last price is invited to meet instead of waiting in silence.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const { seriousInvite, factGuard, R136_PRICE, R136_INVITE } = new Function(`${block}; return { seriousInvite, factGuard, R136_PRICE, R136_INVITE };`)();
const meetingYesSrc = idx.match(/const INVITE_RE[\s\S]*?\nfunction meetingYes[\s\S]*?\n}\n/)[0].replace(/:\s*(any|string|number)(\[\])?(\s*\|\s*null)?/g, '');
const meetingYes = new Function(`${meetingYesSrc}; return meetingYes;`)();

const hand = (why) => ({ reply_messages: [], action: 'handoff', handoff_reason: why, crm_note: 'ملاحظة قديمة' });

test('R136 Hamza: saw it and asks the last price → invited to meet, no handoff', () => {
  const out = seriousInvite(hand('مشتري جاد: قال إنه شاف العقار ويسأل عن آخر سعر: كم آخر سعر البيت'), ['حياك الله'], false);
  assert.deepStrictEqual(out.reply_messages, [R136_PRICE, R136_INVITE]);
  assert.strictEqual(out.action, 'none'); assert.strictEqual(out.handoff_reason, null); assert.ok(out.serious_invite);
  assert.match(out.crm_note, /^مشتري جاد \(R136\)/); assert.match(out.crm_note, /ملاحظة قديمة/);
});
test('R136 the fact guard path (seen + last price after «شوف العقار أول») ends invited too', () => {
  let out = factGuard({ reply_messages: ['شوف العقار اول واذا ناسبك نتكلم في السعر'], action: 'none' }, '', '', 'مرينا هناك ودخلنا عجبني كم اخر سعر');
  assert.strictEqual(out.action, 'handoff');
  out = seriousInvite(out, [], false);
  assert.deepStrictEqual(out.reply_messages, [R136_PRICE, R136_INVITE]); assert.strictEqual(out.fact_handoff, false);
});
test('R136 deposit or booking stays a silent handoff to Ahmed (R79 / R81)', () => {
  const out = seriousInvite(hand('مشتري جاد: يسأل عن الحجز: كم العربون'), [], false);
  assert.strictEqual(out.action, 'handoff'); assert.deepStrictEqual(out.reply_messages, []);
});
test('R136 a fixed price is left to R42', () => {
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [], true).action, 'handoff');
});
test('R136 invited already in the last 7 days → a human takes it (no loop)', () => {
  const out = seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [R136_PRICE, R136_INVITE], false);
  assert.strictEqual(out.action, 'handoff'); assert.deepStrictEqual(out.reply_messages, []);
});
test('R136 other handoffs are not touched', () => {
  for (const w of ['اجتماع: يبي يمر المكتب', 'سؤال ما عندي جوابه: الكهرباء', 'تفاوض: عرض 60']) {
    const out = seriousInvite(hand(w), [], false); assert.strictEqual(out.action, 'handoff'); assert.strictEqual(out.handoff_reason, w);
  }
});
test('R136 his yes to the invitation books the meeting (meetingYes reads our invite)', () => {
  const h = [{ direction: 'inbound', body: 'كم اخر سعر' }, { direction: 'outbound', body: R136_PRICE }, { direction: 'outbound', body: R136_INVITE }, { direction: 'inbound', body: 'تمام بكره العصر' }];
  assert.strictEqual(meetingYes(h), 'office');
  assert.strictEqual(meetingYes([...h.slice(0, 3), { direction: 'inbound', body: 'بفكر وارد عليك' }]), null);
});
test('R136 the invitation passes the R135 negotiation line check (no number, allowed wording)', () => {
  assert.ok(!/\d/.test(R136_PRICE + R136_INVITE));
  const out = factGuard({ reply_messages: [R136_PRICE, R136_INVITE], action: 'none' }, '', '', 'تمام');
  assert.deepStrictEqual(out.reply_messages, [R136_PRICE, R136_INVITE]);
});
test('R136 he already gave a time or place (Hamza 29 Nov) → no second invitation, a person confirms', () => {
  const out = seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [], false, 'افضل عند الڤيلا فترة العصر في حدود هذا الوقت من 4 ونص لحد 5');
  assert.strictEqual(out.action, 'handoff');
  const ok = seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [], false, 'بشوف الاهل وبشاورهم اليوم علي طول كم اخر سعر');
  assert.strictEqual(ok.action, 'none');
});
