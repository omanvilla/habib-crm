// SQL186 (Ahmed 30 Nov 2026 «نعم للثلاثة»): owner net, commission and the internal report on the studies screen are Ahmed's only.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs');
const read=p=>fs.readFileSync(p,'utf8');
const fwd=read('db/changes/186-studies-staff-money.forward.sql'),rb=read('db/changes/186-studies-staff-money.rollback.sql');
const ui=read('crm-price-studies.js');
test('the migration and the supabase copy are the same, guarded by md5',()=>{
  assert.equal(fwd,read('supabase/migrations/20261130170000_studies_staff_money.sql'));
  assert(fwd.includes("md5(d) <> 'cbadf095b683057165be3bde071f2187'"));
});
test('the RPC blanks owner net, commission and the internal report for anyone but the owner',()=>{
  assert(fwd.includes("case when public.my_role() = ''owner'' then s.owner_net end as owner_net"));
  assert(fwd.includes("case when public.my_role() = ''owner'' then s.commission end as commission"));
  assert(fwd.includes("case when public.my_role() = ''owner'' then s.internal_report_path end as internal_report_path"));
  assert(rb.includes("'s.owner_net, '"));
  assert(fwd.includes("name NOT ILIKE '%internal%.pdf'"),'staff can not open the internal PDF from storage either');
});
test('the screen shows the private numbers and the internal PDF to the owner only',()=>{
  assert(ui.includes("const isOwner=()=>typeof currentProfile!=='undefined'&&currentProfile&&currentProfile.role==='owner';"));
  assert(ui.includes("+(isOwner()?'<p class=\"cps-private\">"));
  assert(ui.includes("+(isOwner()?'<button type=\"button\" class=\"btn-secondary\" data-cps=\"file\" data-path=\"'+esc(i.internal_report_path||'')+'\">التقرير الداخلي PDF</button>':'')"));
});
