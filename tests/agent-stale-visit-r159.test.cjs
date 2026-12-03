// R159 (3 Dec 2026, 79475900): «I saw it» with no clear property never closes a postponed or older open visit.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const idx=fs.readFileSync('supabase/functions/whatsapp-reply-agent/index.ts','utf8');
test('the done branch checks the fallback visit before marking it done',()=>{
  const i=idx.indexOf('} else if (out.event === "done") {'), j=idx.indexOf('if (open) w = await db.from("viewings").update({ status: "done" })', i);
  const seg=idx.slice(i,j);
  assert.ok(i>0&&j>i);
  assert.match(seg,/fallbackOnly = !!open && open === only && !\(out\.property_id && open\.property_id === out\.property_id\)/);
  assert.match(seg,/open\.status === "postponed" \|\| String\(open\.viewing_date \|\| ""\) < yesterday/);
  assert.match(seg,/r159_stale_visit/);
});
