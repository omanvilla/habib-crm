const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs');
const sql = fs.readFileSync('supabase/migrations/20261205180000_owner_question_ahmed_first_sql224.sql', 'utf8');
const hot = fs.readFileSync('supabase/functions/whatsapp-owner-hot-alert/index.ts', 'utf8');
const tpl = fs.readFileSync('supabase/functions/whatsapp-visit-templates/index.ts', 'utf8');
test('Ahmed is asked first, the owner only after «اسأل المالك»', () => {
  assert.match(sql, /reason = 'ask_ahmed'/);
  assert.match(sql, /'owner_question_ask:' \|\| g\.property_id/);
  assert.match(sql, /'case', 'waiting_ahmed'/);
  assert.match(sql, /v_ans\.body !~ '\(\(اسأل/);
  assert.match(sql, /'ahmed_answered'/);
});
test('a question naming another area never reaches the owner', () => {
  assert.match(sql, /FUNCTION crm_repair_private\.owner_q_clean/);
  assert.match(sql, /crm_repair_private\.owner_q_clean\(l, p\.area\)/);
  assert.match(sql, /'not_own_property'/);
});
test('no «كتابة او فويس» to owners', () => {
  assert.match(sql, /'لو تجاوبنا عشان نرد '/);
  assert.match(sql, /owner_buyer_question_ar_v2/);
  assert.match(tpl, /owner_buyer_question_ar_v2: "السلام عليكم بخصوص عقارك في \{\{1\}\} في زبون يسأل عن \{\{2\}\} لو تجاوبنا عشان نرد عليه"/);
});
test('Ahmed answer goes to our WA Web list', () => { assert.match(sql, /'ahmed_answer'/); });
test('hot-alert ack for the ask alert', () => { assert.match(hot, /askKey\.startsWith\("owner_question_ask:"\)/); assert.match(hot, /بنسأل المالك عن عقاره بس/); });
