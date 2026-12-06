-- rollback SQL226: drop the new functions and tables (manual_sends holds only the log of hand-sent replies).
-- consistency_check: re-run db/changes/225-missed-call-phone-watch.forward.sql section that defines it, or remove lines q by hand.
DROP FUNCTION IF EXISTS crm_repair_private.reply_quality(int, timestamptz);
DROP FUNCTION IF EXISTS crm_repair_private.manual_send_record(text, text, text, uuid, text, text, text);
DROP FUNCTION IF EXISTS crm_repair_private.save_answer(uuid, text, text, text, uuid);
DROP FUNCTION IF EXISTS crm_repair_private.reply_precheck(text, text, text);
DROP FUNCTION IF EXISTS crm_repair_private.answer_lookup(text, text, int);
DROP FUNCTION IF EXISTS crm_repair_private.reply_chat_context(text);
-- DROP TABLE crm_repair_private.manual_sends; DROP TABLE crm_repair_private.reply_mistakes;  (only with Ahmed's OK: data)
