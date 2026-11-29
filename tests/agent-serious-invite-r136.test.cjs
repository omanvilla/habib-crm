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

const hand = (why, extra = {}) => ({ reply_messages: [], action: 'handoff', handoff_reason: why, crm_note: 'ملاحظة قديمة', category: 'buyer', ...extra });
const ASK = 'مرينا هناك ودخلنا عجبني كم اخر سعر';

test('R136 Hamza: saw it and asks the last price → invited to meet, no handoff', () => {
  const out = seriousInvite(hand('مشتري جاد: قال إنه شاف العقار ويسأل عن آخر سعر: كم آخر سعر البيت'), ['حياك الله'], false, ASK);
  assert.deepStrictEqual(out.reply_messages, [R136_PRICE, R136_INVITE]);
  assert.strictEqual(out.action, 'none'); assert.strictEqual(out.handoff_reason, null); assert.ok(out.serious_invite);
  assert.match(out.crm_note, /^مشتري جاد \(R136\)/); assert.match(out.crm_note, /ملاحظة قديمة/);
});
test('R136 the fact guard path (seen + last price after «شوف العقار أول») ends invited too', () => {
  let out = factGuard({ reply_messages: ['شوف العقار اول واذا ناسبك نتكلم في السعر'], action: 'none' }, '', '', 'مرينا هناك ودخلنا عجبني كم اخر سعر');
  assert.strictEqual(out.action, 'handoff');
  out.category = 'buyer'; out = seriousInvite(out, [], false, ASK);
  assert.deepStrictEqual(out.reply_messages, [R136_PRICE, R136_INVITE]); assert.strictEqual(out.fact_handoff, false);
});
test('R136 deposit or booking stays a silent handoff to Ahmed (R79 / R81)', () => {
  const out = seriousInvite(hand('مشتري جاد: يسأل عن الحجز: كم العربون'), [], false, ASK);
  assert.strictEqual(out.action, 'handoff'); assert.deepStrictEqual(out.reply_messages, []);
});
test('R136 a fixed price is left to R42', () => {
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [], true, ASK).action, 'handoff');
});
test('R136 invited already in the last 7 days → a human takes it (no loop)', () => {
  const out = seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [R136_PRICE, R136_INVITE], false, ASK);
  assert.strictEqual(out.action, 'handoff'); assert.deepStrictEqual(out.reply_messages, []);
});
test('R136 other handoffs are not touched', () => {
  for (const w of ['اجتماع: يبي يمر المكتب', 'سؤال ما عندي جوابه: الكهرباء', 'تفاوض: عرض 60']) {
    const out = seriousInvite(hand(w), [], false, ASK); assert.strictEqual(out.action, 'handoff'); assert.strictEqual(out.handoff_reason, w);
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
test('R136 review: deposit flags, non-buyer, no price question, owner rewrite → untouched', () => {
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار ويبي يكمل الإجراءات', { guard_deposit_serious: true }), [], false, ASK).action, 'handoff');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: صفقة', { category: 'active_deal' }), [], false, ASK).action, 'handoff');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: يعرض 60 كاش'), [], false, 'اعطيك 60 كاش').action, 'handoff');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار'), [], false, 'كم اخر سعر ونحول العربون اليوم').action, 'handoff');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار', { redo: true }), [], false, ASK).action, 'handoff');
});
test('R136 review: «المساحة» / «اقل من 60» are not a time; Arabic digits and weekdays are', () => {
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار'), [], false, 'زرتها والمساحة زينة كم اخر سعر').action, 'none');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار'), [], false, 'شفتها، ما ينزل اقل من 60 ؟').action, 'none');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار'), [], false, 'كم اخر سعر، اقدر امر من ٤ لين ٥').action, 'handoff');
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار'), [], false, 'كم اخر سعر نتقابل الخميس').action, 'handoff');
});
test('R136 review: an earlier R135 pre-visit line does not block the invitation', () => {
  assert.strictEqual(seriousInvite(hand('مشتري جاد: زار'), ['بالنسبة للسعر نتكلم فيه لما نلتقي عند العقار او تزورنا في المكتب'], false, ASK).action, 'none');
});

// R137 (Ahmed 29 Nov): ask first if it suits him, then the office; never the owner, never «عند العقار»
const r137 = new Function(`${block}; return { seriousInvite, fitAnswerInvite, r136Fit, R136_PRICE, R136_INVITE };`)();
test('R137 the texts never name the owner or the property as a meeting place', () => {
  for (const t of [r137.R136_PRICE, r137.R136_INVITE, r137.r136Fit('villa'), r137.r136Fit('house')]) {
    assert.ok(!/المالك|عند العقار|عند الفيلا|عند البيت/.test(t), t);
  }
});
test('R137 price asked without saying it suits him → «الفيلا ناسبتك ؟» only', () => {
  const out = r137.seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [], false, 'كم اخر سعر', 'villa', 'كم اخر سعر');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا ناسبتك ؟']); assert.strictEqual(out.action, 'none');
  assert.strictEqual(out.serious_step, 'fit'); assert.strictEqual(out.handoff_reason, null); assert.match(out.crm_note, /R137/);
});
test('R137 he liked it in an earlier message → straight to the office invitation', () => {
  const out = r137.seriousInvite(hand('مشتري جاد: زار العقار ويسأل عن السعر'), [], false, 'كم اخر سعر', 'villa', 'الفيلا عجبتني ما شاء الله كم اخر سعر');
  assert.deepStrictEqual(out.reply_messages, [r137.R136_PRICE, r137.R136_INVITE]);
});
test('R137 asked the fit already and he asks the price again → invitation', () => {
  const out = r137.seriousInvite(hand('مشتري جاد: يسأل عن السعر'), ['الفيلا ناسبتك ؟'], false, 'كم اخر سعر', 'villa', '');
  assert.deepStrictEqual(out.reply_messages, [r137.R136_PRICE, r137.R136_INVITE]);
});
test('R137 his yes to «ناسبتك ؟» → office invitation; no / thinking / a time → untouched', () => {
  const base = () => ({ reply_messages: ['تمام'], action: 'none', category: 'buyer' });
  for (const y of ['ايوه ناسبتني', 'الحمد لله حلوة', 'نعم', 'اي والله عجبتني بس كم اخر سعر']) {
    const out = r137.fitAnswerInvite(base(), 'الفيلا ناسبتك ؟', ['الفيلا ناسبتك ؟'], y);
    assert.deepStrictEqual(out.reply_messages, [r137.R136_PRICE, r137.R136_INVITE], y);
  }
  for (const n of ['لا ما ناسبتني', 'صغيرة شوي', 'بفكر وارد عليك', 'ايوه بمر بكره العصر', 'تمام كم العربون', '']) {
    const out = r137.fitAnswerInvite(base(), 'الفيلا ناسبتك ؟', ['الفيلا ناسبتك ؟'], n);
    assert.deepStrictEqual(out.reply_messages, ['تمام'], n);
  }
  // our last message was something else → untouched
  assert.deepStrictEqual(r137.fitAnswerInvite(base(), 'متى يناسبك تزور ؟', [], 'ايوه').reply_messages, ['تمام']);
});
test('R137 review: a negated like is not a like; a real handoff after «ناسبتك ؟» is kept', () => {
  for (const said of ['ما عجبتني كثير كم اخر سعر', 'مب حلوة بس كم اخر سعر']) {
    const out = r137.seriousInvite(hand('مشتري جاد: يسأل عن السعر'), [], false, said, 'villa', said);
    assert.deepStrictEqual(out.reply_messages, ['الفيلا ناسبتك ؟'], said);
  }
  const out = r137.seriousInvite(hand('مشتري جاد: يسأل عن السعر'), [], false, 'كم اخر سعر', 'villa', 'الصور حلوة');
  assert.deepStrictEqual(out.reply_messages, ['الفيلا ناسبتك ؟']);
  const h = r137.fitAnswerInvite({ reply_messages: [], action: 'handoff', handoff_reason: 'طلب اتصال: يبي يكلمنا', category: 'buyer' }, 'الفيلا ناسبتك ؟', [], 'ايوه بس ودي اتصل');
  assert.strictEqual(h.action, 'handoff'); assert.strictEqual(h.handoff_reason, 'طلب اتصال: يبي يكلمنا');
});
