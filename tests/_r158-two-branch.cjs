// R158 (3 Dec 2026): the agent runs with UNIFIED_ON = true (Barka is the only number). The older tests extract code slices and
// check the two-branch rules (R9, R48, R66, step F), which still run with UNIFIED_ON = false (the rollback switch). This prelude
// gives those slices the R158 helpers from index.ts itself, with the switch off. tests/agent-unified-number-r158.test.cjs checks
// the switch on.
const fs = require('fs');
const idx = fs.readFileSync(__dirname + '/../supabase/functions/whatsapp-reply-agent/index.ts', 'utf8');
const from = idx.indexOf('const UNIFIED_ON = true;'), to = idx.indexOf('const R66_BARKA_OFFER');
if (from < 0 || to < 0) throw new Error('R158 helpers not found in index.ts');
const src = idx.slice(from, to).replace('const UNIFIED_ON = true;', 'const UNIFIED_ON = globalThis.__R158_ON === true;')
  .replace(/: unknown/g, '').replace(/\(l: string\)/g, '(l)');
Object.assign(globalThis, new Function(src + ';return {UNIFIED_ON,UNIFIED_ROUTE,UNIFIED_NUMBER,MUSCAT_NUMBER_RE,MUSCAT_UNIFIED_LINES,MUSCAT_UNIFIED_EN,MUSCAT_UNIFIED_SAID,muscatLine,servesBranch,investorRoute};')());
