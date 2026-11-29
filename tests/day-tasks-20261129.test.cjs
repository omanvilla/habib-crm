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

test('SQL175: start time only by the assignee, owner tabs, owner tasks in his own voice',()=>{
  const f=read('db/changes/175-day-tasks-times.forward.sql');
  assert(f.includes("IF t.assignee = u AND t.started_at IS NULL AND t.status = 'todo' AND t.task_date ="));
  assert(f.includes('REVOKE ALL ON FUNCTION public.crm_day_task_start(uuid) FROM PUBLIC, anon;'));
  assert.strictEqual(f,read('supabase/migrations/20261129090000_day_tasks_times.sql'));
  const ui=read('crm-day-tasks.js');
  assert(ui.includes("supa.rpc('crm_day_task_start'")&&ui.includes('data-dt="tab"')&&ui.includes("G(it,'اتصل','اتصلي')"));
  assert(ui.includes('if(isBoss())return;')&&ui.includes('a[data-start]'),'only her own action starts the clock');
  assert(!ui.includes('if(openId)start(id)'),'reading a task does not start it');
});

test('SQL176: a meeting needs where+when, Ahmed gets one delayed WhatsApp, undo cancels a waiting alert',()=>{
  const f=read('db/changes/176-day-task-meet-alert.forward.sql');
  assert.strictEqual(f,read('supabase/migrations/20261129100000_day_task_meet_alert.sql'));
  assert(f.includes("RAISE EXCEPTION 'meet_details_required'"));
  assert(f.includes("clock_timestamp() + interval '3 minutes'"));
  const doneBody=f.split('CREATE OR REPLACE FUNCTION public.crm_day_task_done')[1].split('CREATE OR REPLACE FUNCTION public.crm_day_task_undo')[0];
  assert(!doneBody.includes('net.http_post')&&!doneBody.includes('INSERT INTO public.notifications'),'no instant send from the tap');
  assert(f.includes('IF t.alert_sent_sig IS NOT DISTINCT FROM sig THEN'),'same place/time never sent twice');
  assert(f.includes('meet_place = NULL, meet_when = NULL,')&&f.includes("'❌ انلغى الموعد"),'undo cancels a waiting alert, or tells Ahmed it is off');
  assert(f.includes('EXCEPTION WHEN others THEN'),'one bad row never blocks the others');
  assert(f.includes("REVOKE ALL ON FUNCTION crm_repair_private.day_task_alerts_tick() FROM PUBLIC, anon, authenticated;"));
  assert(f.includes("REVOKE ALL ON FUNCTION public.crm_day_task_done(uuid, text, text, text, text) FROM PUBLIC, anon;"));
  const ui=read('crm-day-tasks.js');
  assert(ui.includes('p_place:')&&ui.includes('p_when:')&&ui.includes('data-dt="meet"'));
  assert(!ui.includes('واتساب على طول'),'no promise of an instant alert');
});
