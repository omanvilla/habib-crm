-- Rollback SQL197: stop the 30-minute takeover (chats a human wrote in stay silent until the return button again).
SELECT cron.unschedule('manual_hold_takeover');
DROP FUNCTION IF EXISTS crm_repair_private.manual_hold_takeover_tick(boolean);
