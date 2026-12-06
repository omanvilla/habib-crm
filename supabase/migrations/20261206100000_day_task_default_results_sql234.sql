-- SQL234 (6 Dec 2026): Maram's «خلصت» was greyed out on 22 tasks of today.
-- Cause: tasks added by hand from threads (field_day, owner_leads_dropped, muscat_owners, ...) were inserted with results = '[]',
-- so the card showed «✅ وش صار؟ اختاري وحدة» with no buttons, and «خلصت» stays disabled until a result is picked.
-- Fix: any task saved without result choices gets the standard set for its kind (same sets the 7:12 morning task uses),
-- on insert and on update, plus a backfill of the open rows. Nothing is deleted.
CREATE OR REPLACE FUNCTION crm_repair_private.day_task_default_results(p_kind text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE coalesce(p_kind, '')
    WHEN 'owner' THEN '[{"hot": true, "key": "meet", "label": "📅 موعد نشوف العقار (وين ومتى)"}, {"key": "info", "label": "📝 كلمته وأخذت الجواب (اكتبيه)"}, {"key": "broker", "label": "🏢 طلع وسيط"}, {"key": "later", "label": "⏳ بيفكر أو يتصل بعدين"}, {"key": "sold", "label": "❌ باعه أو ما يبي"}, {"key": "no_answer", "label": "📵 ما رد"}]'::jsonb
    WHEN 'call' THEN '[{"hot": true, "key": "office", "label": "📅 حددنا موعد (وين ومتى)"}, {"key": "info", "label": "📝 كلمته (اكتبي إيش قال)"}, {"key": "later", "label": "⏳ يفكر أو يتصل بعدين"}, {"key": "no", "label": "❌ ما يبي"}, {"key": "no_answer", "label": "📵 ما رد"}]'::jsonb
    WHEN 'booking' THEN '[{"hot": true, "key": "meet", "label": "📅 حددنا زيارة (وين ومتى)"}, {"key": "later", "label": "⏳ بيشوف ويرد"}, {"key": "not_interested", "label": "❌ ما يبيها"}, {"key": "no_answer", "label": "📵 ما رد"}]'::jsonb
    WHEN 'visit' THEN '[{"hot": true, "key": "office", "label": "📅 حددنا موعد (وين ومتى)"}, {"key": "liked_think", "label": "🙂 عجبته بس بيفكر"}, {"key": "visit_later", "label": "📅 ما راح، بيزورها يوم ثاني"}, {"key": "not_liked", "label": "👎 ما عجبته (اكتبي ليش)"}, {"key": "no_answer", "label": "📵 ما رد"}]'::jsonb
    WHEN 'whatsapp' THEN '[{"key": "sent_manual", "label": "✅ أرسلتها"}, {"key": "no_whatsapp", "label": "📵 ما عنده واتساب"}, {"key": "not_needed", "label": "↩️ ما تحتاج (تواصلنا معه)"}]'::jsonb
    ELSE '[{"key": "done", "label": "✅ سويتها (اكتبي وش صار)"}, {"key": "later", "label": "⏳ بكره"}]'::jsonb
  END;
$$;

CREATE OR REPLACE FUNCTION crm_repair_private.day_task_fill_results()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.results IS NULL OR jsonb_typeof(NEW.results) <> 'array' OR jsonb_array_length(NEW.results) = 0 THEN
    NEW.results := crm_repair_private.day_task_default_results(NEW.kind);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS crm_day_task_fill_results ON public.crm_day_tasks;
CREATE TRIGGER crm_day_task_fill_results BEFORE INSERT OR UPDATE OF results, kind ON public.crm_day_tasks
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.day_task_fill_results();

UPDATE public.crm_day_tasks SET results = crm_repair_private.day_task_default_results(kind)
 WHERE status <> 'done' AND (results IS NULL OR jsonb_typeof(results) <> 'array' OR jsonb_array_length(results) = 0);
