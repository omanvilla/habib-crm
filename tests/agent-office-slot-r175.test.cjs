'use strict';
// R175 (Ahmed 5 Dec 2026): the office invitation names a day and an hour; a yes books that slot. Sa (rest house, 4 Dec):
// «جميله الاستراحه لكن تحتاج تعديلات كثير … كم ممكن تخفض» was a silent handoff for 10.5 hours.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const F = new Function(`${block}; return { seriousInvite, factGuard, r175Day, r175Slot, r175InviteSlot, R136_PRICE };`)();
const hand = (why) => ({ reply_messages: [], action: 'handoff', handoff_reason: why, category: 'buyer' });

test('next office day skips Friday and Saturday, never today', () => {
  assert.deepStrictEqual(F.r175Day('2026-12-05'), { date: '2026-12-06', name: 'الأحد' }); // Saturday → Sunday
  assert.deepStrictEqual(F.r175Day('2026-12-03'), { date: '2026-12-06', name: 'الأحد' }); // Thursday → Sunday
  assert.deepStrictEqual(F.r175Day('2026-12-06'), { date: '2026-12-07', name: 'الاثنين' });
});
test('slot moves to 10 then 9 when the hour is held', () => {
  assert.match(F.r175Slot('2026-12-05').text, /يوم الأحد الساعة 11 الصبح يناسبك ؟/);
  const s = F.r175Slot('2026-12-05', ['اجتماع: فلان مكتب الموالح 2026-12-06 11:00 (ينتظر تأكيدك)']);
  assert.strictEqual(s.time, '10:00');
});
test('Sa: liked + discount ask → office invite with day and hour, no handoff', () => {
  const slot = F.r175Slot('2026-12-04');
  const said = 'صباح الخير رحنا الاستراحه جميله الاستراحه لكن تحتاج تعديلات كثير عشان أنا أريد اسكن فيه عائله من ٩ أشخاص كم ممكن تخفض عشان التعديلات';
  const out = F.seriousInvite(hand('مشتري جاد: زار استراحة الرميس وأعجبته'), [], false, said, 'resthouse', said, slot);
  assert.strictEqual(out.handoff_reason, null);
  assert.deepStrictEqual(out.reply_messages, [F.R136_PRICE, slot.text]);
  assert.ok(!/تخفيض|خصم|\d+\s*الف/.test(out.reply_messages.join(' ')));
});
test('the invitation survives the fact guard', () => {
  const slot = F.r175Slot('2026-12-05');
  const out = F.factGuard({ reply_messages: [F.R136_PRICE, slot.text], action: 'none' }, '', '', 'كم اخر سعر');
  assert.deepStrictEqual(out.reply_messages, [F.R136_PRICE, slot.text]);
});
test('a yes books the named slot', () => {
  const t = F.r175Slot('2026-12-05').text;
  assert.deepStrictEqual(F.r175InviteSlot(t, '2026-12-05T08:00:00Z'), { date: '2026-12-06', time: '11:00' });
  assert.strictEqual(F.r175InviteSlot('نرتب لك اجتماع في المكتب، متى يناسبك ؟', '2026-12-05T08:00:00Z'), null);
});
test('meetingYes still reads a yes to the new invitation', () => {
  const src = idx.match(/const INVITE_RE[\s\S]*?\nfunction meetingYes[\s\S]*?\n}\n/)[0].replace(/:\s*(any|string|number)(\[\])?(\s*\|\s*null)?/g, '');
  const meetingYes = new Function(`${src}; return meetingYes;`)();
  const h = [{ direction: 'inbound', body: 'كم اخر سعر' }, { direction: 'outbound', body: F.R136_PRICE }, { direction: 'outbound', body: F.r175Slot('2026-12-05').text }, { direction: 'inbound', body: 'تمام ان شاء الله' }];
  assert.strictEqual(meetingYes(h), 'office');
});
test('R175b: office location asks are told apart from property ones', () => {
  const re = new Function(idx.match(/const OFFICE_LOC_ASK = [^\n]+/)[0] + '; return OFFICE_LOC_ASK;')();
  for (const t of ['ابعت لوكيشن المكتب', 'وين المكتب ؟', 'ممكن موقع المكتب', 'مكتبكم وين']) assert.ok(re.test(t), t);
  for (const t of ['ابعت اللوكيشن', 'وين الفيلا', 'موقع البيت']) assert.ok(!re.test(t), t);
  assert.match(idx, /OFFICE_LOC_ASK\.test\(newestIn\)/);
});

test('R175b: the office answer is the Al Khoudh location message, never «مكتب بركاء», no commas in the R175 invite', () => {
  const t = new Function(idx.match(/export const OFFICE_LOC_TEXT = [^\n]+/)[0].replace('export ', '') + '; return OFFICE_LOC_TEXT;')();
  assert.match(t, /الخوض/); assert.match(t, /مزون سكوير/); assert.doesNotMatch(t, /بركاء/);
  assert.match(idx, /texts = \[\.\.\.texts\.filter\([^\n]+OFFICE_LOC_TEXT\]/);
  assert.doesNotMatch(F.r175Slot('2026-12-05').text, /[،,.]/);
});

test('R175c: «active_deal» with only a visit-stage deal is still invited; a real deal is not', () => {
  const sa = 'كم ممكن تخفض عشان التعديلات'; const liked = 'جميله الاستراحه لكن تحتاج تعديلات كثير';
  const slot = F.r175Slot('2026-12-05');
  const a = { ...hand('مشتري جاد: زار الاستراحة ويسأل عن التخفيض'), category: 'active_deal', no_hot_deal: true };
  F.seriousInvite(a, [], false, sa, 'استراحة', `${liked} ${sa}`, slot);
  assert.strictEqual(a.action, 'none'); assert.strictEqual(a.guard_r175_slot, true);
  const b = { ...hand('مشتري جاد: زار الاستراحة ويسأل عن التخفيض'), category: 'active_deal' };
  F.seriousInvite(b, [], false, sa, 'استراحة', `${liked} ${sa}`, slot);
  assert.strictEqual(b.action, 'handoff');
  assert.match(idx, /\(conv as any\)\._noHotDeal = !openDeals\.some/);
});
