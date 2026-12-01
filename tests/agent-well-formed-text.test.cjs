'use strict';
// 1 Dec 2026: every chat with the rent reel DgXsHZuiR8T failed with «Invalid body: failed to parse JSON value»: short(caption, 300)
// cut inside 👨‍👩‍👧‍👦 and left a lone surrogate, which OpenAI refuses. short() never leaves half an emoji; OpenAI bodies use wfJson.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const idx = fs.readFileSync(path.join(__dirname, '../supabase/functions/whatsapp-reply-agent/index.ts'), 'utf8').replace(/\r\n/g, '\n');
const pick = (name) => idx.split('\n').find((l) => l.includes(`const ${name} = `)).replace('export const', 'const').replace(/:\s*(string|unknown)/g, '').replace(/n = 1500\)/, 'n = 1500)');
const F = new Function(`${pick('wellFormed')}\n${pick('wfJson')}\n${pick('short')}\nreturn { wellFormed, wfJson, short };`)();
const lone = (s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

test('short never ends inside an emoji (the real caption cut at 300)', () => {
  const cap = 'x'.repeat(299) + '👨‍👩‍👧‍👦 تناسب العائلات';
  assert.ok(lone(cap.slice(0, 300)), 'the old cut did split it');
  const out = F.short(cap, 300);
  assert.ok(!lone(out)); assert.ok(out.endsWith('…'));
  assert.doesNotThrow(() => JSON.parse(JSON.stringify({ t: out })));
});
test('wellFormed keeps whole emoji and Arabic, drops only halves', () => {
  assert.strictEqual(F.wellFormed('فيلا 🏡 للإيجار'), 'فيلا 🏡 للإيجار');
  assert.strictEqual(F.wellFormed('a\uD83Db\uDC69c'), 'abc');
});
test('wfJson cleans nested strings, keeps the rest', () => {
  const s = F.wfJson({ input: [{ content: [{ text: 'ok\uD83D' }] }], n: 3, b: true });
  assert.ok(!/\\ud83d/i.test(s)); assert.deepStrictEqual(JSON.parse(s), { input: [{ content: [{ text: 'ok' }] }], n: 3, b: true });
});
test('both OpenAI calls send wfJson bodies', () => {
  const calls = idx.split('api.openai.com/v1/responses').slice(1).map((x) => x.slice(0, 400));
  assert.ok(calls.length >= 2); for (const c of calls) assert.match(c, /body: wfJson\(/);
});
