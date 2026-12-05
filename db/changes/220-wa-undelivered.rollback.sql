-- Rollback SQL220 (refused WhatsApp messages → Maram tasks). Keeps the delivery_error column and the data
-- (tasks already made stay; close them from «مهامي اليوم» if needed).
DROP TRIGGER IF EXISTS zz_template_guard ON public.whatsapp_outreach_queue;
DROP TRIGGER IF EXISTS crm_outbound_failed_followup ON public.whatsapp_messages;
DROP TRIGGER IF EXISTS a10_delivery_error_capture ON public.whatsapp_messages;
