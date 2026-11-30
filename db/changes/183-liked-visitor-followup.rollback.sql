-- Rollback SQL183: stop the liked-visitor follow-up. Rows it already wrote (outreach queue, automation events, Maram's day tasks
-- with source 'liked_followup') stay as history; nothing is deleted.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'liked_visitor_tick';
DROP FUNCTION IF EXISTS crm_repair_private.liked_visitor_tick(boolean);
