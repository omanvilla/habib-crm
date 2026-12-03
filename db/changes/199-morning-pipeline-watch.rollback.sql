-- SQL199 rollback
select cron.unschedule('morning_pipeline_watch') where exists (select 1 from cron.job where jobname = 'morning_pipeline_watch');
drop function if exists crm_repair_private.morning_pipeline_watch();
