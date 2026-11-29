-- SQL179 (29 Nov 2026, Ahmed: «خليه يرسل للمالك على طول … بس أهم شيء بعدين يوقف على طول، العقل ما يكمل مع المالك»):
-- once the key question to an owner (whatsapp_outreach_queue kind owner_key) is actually SENT (status → sent), the reply agent is
-- muted on that owner's chat at once (muting on send, not on queue, so an unsent ask never mutes and the negotiation hold still works), so the owner's answer is never answered by the agent; SQL178 step 2 sends the answer to Ahmed.
-- whatsapp-outreach still sends the owner_key row itself (it allows a muted chat for that kind only). Unmute: «كمّل يا عقل».
-- Rollback: 179-owner-key-mute.rollback.sql
SET LOCAL lock_timeout = '10s';
CREATE OR REPLACE FUNCTION crm_repair_private.owner_key_mute()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.whatsapp_conversations
     SET agent_muted = true, agent_muted_reason = 'المفتاح: سألنا المالك عن المفتاح، العقل ما يكمل معه (SQL179)', updated_at = now()
   WHERE id = NEW.conversation_id AND NOT coalesce(agent_muted, false);
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.owner_key_mute() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS crm_owner_key_mute ON public.whatsapp_outreach_queue;
CREATE TRIGGER crm_owner_key_mute AFTER UPDATE OF status ON public.whatsapp_outreach_queue
  FOR EACH ROW WHEN (NEW.kind = 'owner_key' AND NEW.status = 'sent' AND OLD.status IS DISTINCT FROM 'sent' AND NOT coalesce(NEW.dry_run, false)) EXECUTE FUNCTION crm_repair_private.owner_key_mute();
