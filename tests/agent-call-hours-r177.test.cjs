'use strict';
// R177 (Ahmed 5 Dec 2026): calls Sunday to Thursday 8 AM to 4 PM Muscat; weekends and after hours WhatsApp only.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const strip = (b) => b.replace(/export function/g, 'function').replace(/export const/g, 'const')
  .replace(/:\s*(any|string|number|boolean|unknown)(\[\])?/g, '').replace(/new Set<\w+>\(/g, 'new Set(');
const block = strip(idx.split('// <fact-guard>')[1].split('// </fact-guard>')[0]);
const F = new Function(`${block}; return { r177OffHours, r177Line };`)();

test('office hours: Sun-Thu 8-16 Muscat open, Fri/Sat weekend, evenings after hours', () => {
  assert.strictEqual(F.r177OffHours(Date.parse('2026-12-05T11:59:00Z')), 'weekend');      // Sat 3:59 PM
  assert.strictEqual(F.r177OffHours(Date.parse('2026-12-04T06:00:00Z')), 'weekend');      // Fri 10 AM
  assert.strictEqual(F.r177OffHours(Date.parse('2026-12-06T04:00:00Z')), '');             // Sun 8:00 AM
  assert.strictEqual(F.r177OffHours(Date.parse('2026-12-06T11:59:00Z')), '');             // Sun 3:59 PM
  assert.strictEqual(F.r177OffHours(Date.parse('2026-12-06T12:00:00Z')), 'after_hours');  // Sun 4:00 PM
  assert.strictEqual(F.r177OffHours(Date.parse('2026-12-07T03:59:00Z')), 'after_hours');  // Mon 7:59 AM
});

test('the line names the hours, no promise, no commas', () => {
  for (const k of ['weekend', 'after_hours']) {
    const t = F.r177Line(k);
    assert.match(t, /من الأحد للخميس من 8 الصبح لين 4 العصر/);
    assert.doesNotMatch(t, /[،,.]|بتصل|بنتصل|بنتواصل|الساعة/);
  }
  assert.match(F.r177Line('weekend'), /اليوم إجازة/);
  assert.match(idx, /out\.guard_r177_after_hours = offH/);
});

test('«اتصل عليكم ما تردون» counts as a call about us; the model\'s R12 line is replaced off hours', () => {
  const m = idx.match(/const R177_MISSED = (\/.+\/);/);
  assert.ok(m, 'R177_MISSED defined');
  const re = eval(m[1]);
  assert.ok(re.test('لو سمحت اتصل عليكم من رقم بحريني ما تردون؟!!!'));
  assert.ok(re.test('دقيت عليكم محد يرد'));
  assert.ok(!re.test('ما ترد على سؤالي ليش'));
  assert.ok(!re.test('اتصل بالمالك وخبرني'));
  assert.match(idx, /texts\.some\(\(t: string\) => \/\(اول\|أول\)\\s\*ما\\s\*يفض\//);
  assert.doesNotMatch(idx, /مسقط \(رقم 71770030\)/);
});
