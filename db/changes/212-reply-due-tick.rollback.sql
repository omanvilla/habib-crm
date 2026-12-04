-- SQL212 rollback: set the agent's REPLY_DELAY_S to 0 (or roll the agent back) FIRST, then:
SELECT cron.unschedule('reply_due_tick') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'reply_due_tick');
DROP FUNCTION IF EXISTS crm_repair_private.reply_due_tick();
DROP TABLE IF EXISTS crm_repair_private.reply_due_calls;
