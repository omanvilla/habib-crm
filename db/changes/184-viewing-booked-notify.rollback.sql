-- Rollback SQL184: stop the visit-booked notices to Ahmed. Event rows stay as history.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'viewing_booked_notify';
DROP FUNCTION IF EXISTS crm_repair_private.viewing_booked_notify_tick(boolean);
