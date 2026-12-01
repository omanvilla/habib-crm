'use strict';
// R149 (sales review 1 Dec 2026): no visit is noted from an unsure «coming» (R130), from the Meta ad's ready-made button alone,
// or for today at 16:00 once that hour is gone.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs');
const idx = fs.readFileSync(require('node:path').join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8');
const re = (name) => { const m = idx.match(new RegExp(`(?:export )?const ${name} = (\\/.+\\/[a-z]*);`)); assert.ok(m, name); return eval(m[1]); };
test('R149 unsure words (real messages of 30 Nov)', () => {
  const U = re('UNSURE_R149');
  for (const s of ['بشوفهم متى يفضيو بضبط لازم تكون متواجد ف موقع ولا ترسل نوقع و نروح نشوف؟',
    'وإن شاء الله قبل لا أجي بيوم ولا حاجة بتواصل معك، لأني ما أعرف متى الصراحة بجي، لكن إن شاء الله خلال أيام ما جاي',
    'يمكن نروح بعدين', 'الاسبوع الجاي نجي']) assert.ok(U.test(s), s);
  for (const s of ['بعد شويا نروح', 'احنا وصلنا رميس', 'انتظر اللوكيشن', 'الحين جايين', 'في الطريق']) assert.ok(!U.test(s), s);
  for (const s of ['مدري متى بجي', 'اذا فضيت امر', 'على حسب الدوام', 'مب متأكد', 'يمكن، نشوف', 'ما ادري متى بجي']) assert.ok(U.test(s), s);
});
test('R149 sure-now words keep the visit (review cases)', () => {
  const U = re('UNSURE_R149'); const N = re('SURE_NOW_R149');
  for (const s of ['وصلت الحين بكلمك', 'انا عند البيت بتواصل معك اذا ما لقيته', 'طالع الحين بخبرك لما اوصل', 'في الطريق، برجع لك لما اوصل',
    'وصلنا متى اقدر ادخل؟', 'جاي الحين قبل ما اوصل برسلك', 'الحين جايين يمكن نتأخر شوي', 'احنا بالطريق احتمال نتأخر']) assert.ok(!(U.test(s) && !N.test(s)), s);
  for (const s of ['بشوفهم متى يفضيو بضبط لازم تكون متواجد ف موقع ولا ترسل نوقع و نروح نشوف؟',
    'وإن شاء الله قبل لا أجي بيوم ولا حاجة بتواصل معك، لأني ما أعرف متى الصراحة بجي، لكن إن شاء الله خلال أيام ما جاي',
    'الحين ما اقدر، بشوف متى افضى', 'ما ادري متى، الحين مشغول', 'مب متأكد متى جايين']) assert.ok(U.test(s) && !N.test(s), s);
  assert.ok(!U.test('انا ادري متى بجي'));
});
test('R149 ad buttons', () => {
  const B = re('AD_BUTTON_R149');
  const strip = (s) => s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  for (const s of ['أبي أزور فيلا الرميس اليوم', 'أبي أزور فيلا الرميس باكر', 'عندي سؤال عن فيلا الرميس قبل الزيارة', '\u200fأبي أزور فيلا الرميس اليوم.', 'أبغى أزور الفيلا اليوم']) assert.ok(B.test(strip(s)), s);
  for (const s of ['أبي أزور فيلا الرميس اليوم الساعة 5', 'ابي ازورها اليوم العصر', 'بجي اليوم', 'أريد بيت صغير طابق واحد بحدود 38,000']) assert.ok(!B.test(s), s);
});
test('R149 wiring', () => {
  assert.match(idx, /if \(UNSURE_R149\.test\(saidR149\) && !SURE_NOW_R149\.test\(saidR149\)\) out\.no_location_visit = true;/);
  assert.match(idx, /filter\(\(t: string\) => !isAdButtonR149\(t\)\)/);
  assert.match(idx, /insR149\.some\(btnR149\)/);
  assert.match(idx, /out\.no_location_visit = true; out\.guard_ad_button_no_visit = true;/);
  assert.match(idx, /ضغط زر جاهز في الإعلان: «/);
  assert.match(idx, /why: "r149_no_hour_late"/);
  // nowHM is declared before the R149 late check uses it
  assert.ok(idx.indexOf('const nowHM = ') < idx.indexOf('why: "r149_no_hour_late"'));
});
