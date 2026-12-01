'use strict';
// 1 Dec 2026 (Ahmed: «هنا كلام غير وهناك كلام غير»): on that day 8 live agent rules (R130–R133, R138, R139, R148, R149) were not
// written in docs/agent-rules.md, 5 more sat after the scenarios heading where the reply auditor does not read, and rules.ts
// had lines typed by hand. These checks make the pull request fail when the code, the rules document and the auditor's digest
// say different things.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const root = path.join(__dirname, '..');
const md = fs.readFileSync(path.join(root, 'docs/agent-rules.md'), 'utf8');
const [rulesPart, afterScenarios = ''] = md.split('\n## سيناريوهات');
const agentDir = path.join(root, 'supabase/functions/whatsapp-reply-agent');
const code = ['index.ts', 'brain.ts'].map((f) => fs.readFileSync(path.join(agentDir, f), 'utf8')).join('\n');
const documented = (r) => new RegExp(r + '(?![0-9])').test(rulesPart);

test('every rule number an agent test is named after is written in the rules section', () => {
  const ids = fs.readdirSync(__dirname).flatMap((f) => (/^agent-.*\.test\.cjs$/.test(f) ? [...f.matchAll(/r(\d{2,3})(?![0-9])/g)].map((m) => 'R' + m[1]) : []));
  assert.ok(ids.length >= 10);
  for (const r of new Set(ids)) assert.ok(documented(r), `${r} has a test but is not written in docs/agent-rules.md (rules section)`);
});
test('every rule number from R100 up that the agent code names is written in the rules section', () => {
  const ids = new Set([...code.matchAll(/\bR(1\d\d|[2-9]\d\d)(?![0-9])/g)].map((m) => 'R' + m[1]));
  assert.ok(ids.size >= 20);
  const missing = [...ids].filter((r) => !documented(r));
  assert.deepStrictEqual(missing, [], 'in the agent code but not in docs/agent-rules.md: ' + missing.join(', '));
});
test('no rule is written after the scenarios heading (the reply auditor stops reading there)', () => {
  const late = afterScenarios.split('\n').filter((l) => /^(- )?\*\*R\d+/.test(l)).map((l) => l.slice(0, 20));
  assert.deepStrictEqual(late, []);
});
test('rules.ts is exactly what build-rules.cjs makes from docs/agent-rules.md (no hand edits, not stale)', () => {
  const { build, OUT } = require('../supabase/functions/whatsapp-reply-audit/build-rules.cjs');
  assert.strictEqual(fs.readFileSync(OUT, 'utf8'), build(), 'run: node supabase/functions/whatsapp-reply-audit/build-rules.cjs');
});
