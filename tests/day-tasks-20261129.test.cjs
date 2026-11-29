// SQL173 «مهامي اليوم» (29 Nov 2026): static checks on the migration and the page.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('SQL173: table closed to authenticated, functions guarded, owner_note only for owner/manager',()=>{
  const f=read('db/changes/173-day-tasks.forward.sql');
  assert(f.includes('REVOKE ALL ON public.crm_day_tasks FROM PUBLIC, anon, authenticated;'));
  assert(f.includes("CASE WHEN r = 'owner' THEN jsonb_build_object('owner_note', t.owner_note)"));
  assert(f.includes('(boss OR t.assignee = u)'));
  assert(f.includes("IF t.assignee <> u AND r NOT IN ('owner', 'manager') THEN RAISE EXCEPTION 'not_your_task'"));
  for(const fn of ['crm_day_tasks(date)','crm_day_task_done(uuid, text, text)','crm_day_task_undo(uuid)'])
    assert(f.includes('REVOKE ALL ON FUNCTION public.'+fn+' FROM PUBLIC, anon;'),fn);
  assert(!/owner_net|expected_commission/.test(f.replace(/^--.*$/mg,'')),'no money columns');
  assert(f.includes("'event_key', 'day_task:'"),'hot result alert is deduplicated');
  assert.strictEqual(f,read('supabase/migrations/20261129060000_day_tasks.sql'));
});
test('page: reads only through the RPCs, no money words, wired in index and menu',()=>{
  const ui=read('crm-day-tasks.js');
  assert(ui.includes("supa.rpc('crm_day_tasks'")&&ui.includes("supa.rpc('crm_day_task_done'")&&ui.includes("supa.rpc('crm_day_task_undo'"));
  assert(!/from\('crm_day_tasks'\)|owner_net|commission/.test(ui));
  assert(ui.includes("role()==='owner'&&it.owner_note"),'owner note shown only to the boss');
  const idx=read('index.html');
  assert(idx.includes('crm-day-tasks.js?v=')&&idx.includes('crm-day-tasks.css?v='));
  assert(read('crm-simple-ui.js').includes("['اليوم',['mytasks',"));
});
