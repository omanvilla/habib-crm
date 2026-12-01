-- Rollback of SQL192: stop recognising forwarded media. The table and its rows stay (no data is deleted).
ALTER TABLE public.whatsapp_messages DISABLE TRIGGER whatsapp_known_media_apply;
ALTER TABLE public.whatsapp_messages DISABLE TRIGGER whatsapp_known_media_learn;
