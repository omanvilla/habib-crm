-- SQL232 (rulebook 1.35, Ahmed 6 Dec 2026 11:11): «واتساب فقط الشيء ضروري … اهم شيء ان نخفف التكلفة».
-- whatsapp-owner-hot-alert keeps every non-essential alert as owner_notify (status applied, payload.digest = true, no Meta
-- message). This reads them back for Claude: the morning report, the coordinator and the threads show them to Ahmed in Claude.
-- today = an item that may need Ahmed the same day (a client waiting, a new viewing, a confirmed meeting, a serious mistake).
CREATE OR REPLACE FUNCTION crm_repair_private.ahmed_digest(p_hours int DEFAULT 24)
RETURNS TABLE (at timestamptz, kind text, today boolean, conversation_id uuid, property_id uuid, text text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT e.created_at,
         split_part(coalesce(e.payload->>'event_key', ''), ':', 1),
         split_part(coalesce(e.payload->>'event_key', ''), ':', 1) IN ('waiting', 'waiting_digest', 'viewing_notice', 'meeting_confirmed', 'reply_audit', 'alert_resume', 'alert_resume_done', 'takeover', 'price_study_reaction'),
         e.conversation_id, e.property_id, e.payload->>'text'
    FROM public.whatsapp_automation_events e
   WHERE e.action_type = 'owner_notify' AND coalesce((e.payload->>'digest')::boolean, false)
     AND e.created_at > now() - make_interval(hours => greatest(1, least(p_hours, 168)))
   ORDER BY 3 DESC, 1 DESC;
$$;
REVOKE ALL ON FUNCTION crm_repair_private.ahmed_digest(int) FROM PUBLIC, anon, authenticated;
