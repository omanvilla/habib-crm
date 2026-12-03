-- SQL199 (3 Dec 2026): alert Ahmed on WhatsApp when the dawn Claude tasks did not run.
-- Why: night of 2→3 Dec the Claude plan paused; «مهام اليوم» (3:37) and «تقرير الصباح» (4:11)
-- did not fire and nobody knew until a thread checked by hand. Supabase keeps running during a
-- Claude pause, so the watch lives here. Proxy: the 3:37 task always writes today's rows with
-- source='claude_morning'; none by 4:20 Muscat (Sat–Thu) = the dawn routines did not run.
create or replace function crm_repair_private.morning_pipeline_watch()
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_company uuid := '39384059-ac7e-44a7-858a-dc25fcbb7043';
  v_today date := (now() at time zone 'Asia/Muscat')::date;
  v_rows int;
begin
  if extract(isodow from v_today) = 5 then
    return 'friday';
  end if;
  select count(*) into v_rows
    from public.crm_day_tasks
   where task_date = v_today and source = 'claude_morning'
     and created_at >= (v_today::timestamp at time zone 'Asia/Muscat');
  if v_rows > 0 then
    return 'ok ' || v_rows;
  end if;
  perform crm_repair_private.missed_call_notify(
    v_company, 'barka',
    '⚠️ مهام الفجر وتقرير الصباح ما اشتغلوا اليوم (الساعة 4:20). غالباً اشتراك Claude واقف أو خلص. الواتساب والعقل شغالين عادي. افتح Claude وقل «شغّل مهام اليوم والتقرير».',
    'morning_watch:' || v_today::text);
  return 'alerted';
end $$;

revoke all on function crm_repair_private.morning_pipeline_watch() from public, anon, authenticated;

select cron.unschedule('morning_pipeline_watch') where exists (select 1 from cron.job where jobname = 'morning_pipeline_watch');
select cron.schedule('morning_pipeline_watch', '20 0 * * 0-4,6', $c$ select crm_repair_private.morning_pipeline_watch(); $c$);
