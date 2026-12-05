'use strict';
// SQL203 (Ahmed 4 Dec 2026, rulebook 5.13): nothing that reaches an owner names a real sale. Saud took «فلل انباعت فعلاً عن
// طريق المكتب» from his study and priced his villa on another owner's sale. price-study reads the owner message and PDF when
// it pulls the files and again before it sends.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const fn=fs.readFileSync('supabase/functions/price-study/index.ts','utf8');
const mig=fs.readFileSync('supabase/migrations/20261204160000_owner_report_no_deals_sql203.sql','utf8');
const doc=fs.readFileSync('docs/ربط-التسعير-الآلي.md','utf8'),book=fs.readFileSync('docs/كتاب-التعليمات.md','utf8');

function load(){
  const re=fn.match(/const DEALS_RE = (\/.*\/i);/)[1];
  const ctx={};vm.createContext(ctx);
  vm.runInContext(`const short=(v,n=400)=>{const s=String(v??'').trim();return s.length>n?s.slice(0,n)+'…':s};const DEALS_RE=${re};`+fn.match(/const dealsIn = .*;/)[0].replace('(text: unknown)','(text)')+';this.dealsIn=dealsIn;',ctx);
  return ctx.dealsIn;
}
test('the owner message check catches a real sale and leaves listings alone',()=>{
  const dealsIn=load();
  for(const bad of [
    'درسنا الفلتين على الفلل المشابهة المعروضة والمبيعات الفعلية في المنطقة',
    'درسنا أرضك على الأراضي المعروضة الحين والصفقات الفعلية في المنطقة',
    'فيلا في الهرم انباعت بـ 59,000 في نوفمبر',
    'أرض بيعت بـ 13,500 في 2025',
    'صفقات فعلية أنجزها المكتب في السيب',
    'فلل انباعت فعلاً عن طريق المكتب',
    'احنا بعنا فيلا جنبك',
  ])assert(dealsIn(bad),bad);
  for(const ok of [
    'هذي دراسة سعر فيلتك في الخوض والتقرير مرفق\nالسعر المتوقع المبدئي اللي يوصلك صافي 82500 ريال حسب الفلل المشابهة المعروضة حالياً',
    'خلصنا دراسة سعر أرضك في الحرادي\nالتقرير مرفق وفيه أسعار الأراضي المعروضة حولك\nيناسبك هذا السعر ؟',
    'نبيع فيلتك بسرعة لو السعر مناسب ؟',
  ])assert.equal(dealsIn(ok),null,ok);
});
test('pull_files sends a report with a sale back to the pricing run, and send holds it',()=>{
  const pull=fn.slice(fn.indexOf('async function pullFiles'),fn.indexOf('// ---------- sending to the owner'));
  assert(pull.includes('owner_report_mentions_sales'));
  assert(pull.includes('owner_report_check_unavailable'));
  const send=fn.slice(fn.indexOf('async function sendStudy'),fn.indexOf('// SQL150: the owner\'s price fits'));
  const guard=send.indexOf('const deals = await ownerDeals(s)');
  assert(guard>0,'send reads the report');
  assert(guard<send.indexOf('metaUpload'),'before anything is uploaded or sent');
  assert(send.includes('set("approved", `owner_report_mentions_sales'));
  assert(send.includes('set("approved", `owner_report_check_unavailable'),'a failed check holds, never sends');
  assert(fn.includes('owner_report_check: r.hit ? `mentions_sales: ${r.hit}` : "clean"'));
});
test('the column, the pricing instructions and the rulebook say the same',()=>{
  assert(mig.includes('add column if not exists owner_report_check text'));
  assert(doc.includes('5.13')&&doc.includes('owner_report_mentions_sales'));
  assert(book.includes('| 5.13 |'));
});
test('5 Dec 2026 (rulebook 5.15): the owner report is a cost sheet, a table of competing listings is caught too',()=>{
  const rules=fn.slice(fn.indexOf('const DEALS_RULES'),fn.indexOf('async function reportDeals'));
  assert(rules.includes('5.15')&&rules.includes('معروضة للبيع'),'the model check flags competing listings');
  assert(fn.includes('وأي جدول عقارات منافسة معروضة'),'the files_failed note tells the pricing run what to fix');
  assert(doc.includes('تقرير المالك صار على التكلفة')&&doc.includes('docs/templates/owner-cost-study.html'));
  assert(book.includes('| 5.15 |')&&book.includes('| 5.17 |'));
  const tpl=fs.readFileSync('docs/templates/owner-cost-study.html','utf8');
  assert(tpl.includes('أرقامكم الفعلية')&&tpl.includes('ليست تثميناً عقارياً معتمداً'));
  assert(!/انباع|صفق|معروض حالياً/.test(tpl),'the template itself names no sale and no listing');
});
