-- Rollback of SQL179: the trigger and its function. Chats already muted stay muted («كمّل يا عقل» unmutes one).
DROP TRIGGER IF EXISTS crm_owner_key_mute ON public.whatsapp_outreach_queue;
DROP FUNCTION IF EXISTS crm_repair_private.owner_key_mute();
