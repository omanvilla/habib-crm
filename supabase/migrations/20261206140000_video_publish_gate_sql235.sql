-- SQL235 (6 Dec 2026, rulebook 9.18): hard pre-publish gate for property videos.
-- Why: the Rumais 64 reel went to Instagram at 3:12 although the rule (5 Dec) says Instagram /
-- Facebook / YouTube Shorts must be under 3:00. The rule lived only in project memory and nothing
-- checked it before pressing «Schedule». Ahmed 6 Dec 5:58 PM: «ما اريد ارجع مرة ثانية بنفس الاخطاء».
--
-- How it is used (docs/فريق-المنصات.md «بوابة النشر»):
--   1) ffprobe the exact file that will be uploaded (duration in seconds).
--   2) select * from crm_repair_private.video_gate(property_id, 'file name/url', duration, caption, array['instagram','youtube','tiktok']);
--   3) any row with ok = false  => do not schedule that platform until fixed.
--   4) consistency_check() line `video_published_without_gate` (fix) catches an Instagram / Facebook / YouTube
--      publish row in property_marketing_events with no passing gate row for that platform in the 24h before it.
-- Amended same day after the independent audit (rule 1.36): available-only, property_id required,
-- error text matches the rule (start at the facade), misses cover facebook/youtube too.

CREATE TABLE IF NOT EXISTS crm_repair_private.video_publish_gate (
  id bigserial PRIMARY KEY,
  property_id uuid,
  file_ref text NOT NULL,
  duration_sec numeric NOT NULL,
  platform text NOT NULL,
  ok boolean NOT NULL,
  reasons text[] NOT NULL DEFAULT '{}',
  caption text,
  checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE crm_repair_private.video_publish_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.video_publish_gate FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_repair_private.video_gate(
  p_property_id uuid, p_file_ref text, p_duration_sec numeric, p_caption text, p_platforms text[])
RETURNS TABLE(platform text, ok boolean, reasons text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
#variable_conflict use_column
DECLARE
  v_pl text;
  v_r text[];
  v_prop record;
BEGIN
  IF p_duration_sec IS NULL OR p_duration_sec <= 0 THEN
    RAISE EXCEPTION 'video_gate: duration_sec is required (ffprobe the exact upload file)';
  END IF;
  SELECT p.status, coalesce(p.archived, false) AS archived, coalesce(p.internal_name, p.title) AS name
    INTO v_prop FROM public.properties p WHERE p.id = p_property_id;

  FOREACH v_pl IN ARRAY p_platforms LOOP
    v_r := '{}';
    v_pl := lower(trim(v_pl));
    -- 9.18: short-form platforms must stay under 3:00 (179.0 s leaves a safety second)
    IF v_pl IN ('instagram', 'facebook', 'youtube', 'youtube_shorts') AND p_duration_sec > 179.0 THEN
      v_r := v_r || ('المدة ' || floor(p_duration_sec / 60)::int || ':' || lpad((floor(p_duration_sec)::int % 60)::text, 2, '0')
                     || ' أطول من 2:59 (ابدأ من دخلة البوابة لما الواجهة تبين، ولو ما كفى سرعة 1.1)');
    END IF;
    IF v_pl = 'tiktok' AND p_duration_sec > 600 THEN
      v_r := v_r || 'تيك توك: أطول من 10 دقايق'::text;
    END IF;
    -- 9.1: caption rules
    IF coalesce(p_caption, '') = '' THEN
      v_r := v_r || 'الكابشن فاضي'::text;
    ELSE
      IF p_caption ~ '#' THEN v_r := v_r || 'في هاشتاق في الكابشن (9.1)'::text; END IF;
      IF p_caption !~ '92344273' THEN v_r := v_r || 'الكابشن ما فيه رقم الواتساب 92344273 (9.1، 1.19)'::text; END IF;
      IF p_caption ~ '71770030' THEN v_r := v_r || 'الكابشن فيه رقم مسقط القديم (1.19)'::text; END IF;
    END IF;
    -- the property must be one we can sell
    IF p_property_id IS NULL THEN
      v_r := v_r || 'ما في property_id: البوابة لازم تعرف العقار'::text;
    ELSIF v_prop IS NULL OR v_prop.archived OR v_prop.status <> 'available' THEN
      v_r := v_r || ('العقار مب متاح في النظام (' || coalesce(v_prop.status, 'ما لقيناه') || ')');
    END IF;

    INSERT INTO crm_repair_private.video_publish_gate(property_id, file_ref, duration_sec, platform, ok, reasons, caption)
    VALUES (p_property_id, p_file_ref, p_duration_sec, v_pl, cardinality(v_r) = 0, v_r, p_caption);
    platform := v_pl; ok := cardinality(v_r) = 0; reasons := v_r;
    RETURN NEXT;
  END LOOP;
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.video_gate(uuid, text, numeric, text, text[]) FROM PUBLIC, anon, authenticated;

-- Instagram / Facebook / YouTube publishes (last 3 days) that had no passing gate row for that property in the 24h before
CREATE OR REPLACE FUNCTION crm_repair_private.video_gate_misses(p_days int DEFAULT 3)
RETURNS TABLE(event_id uuid, property_name text, url text, published_at timestamptz, why text)
LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
  SELECT e.id, coalesce(p.internal_name, p.title), e.url, e.published_at,
         CASE WHEN g.bad IS NOT NULL THEN 'نزل رغم إن البوابة رفضته: ' || g.bad ELSE 'نزل بدون بوابة النشر' END
    FROM public.property_marketing_events e
    LEFT JOIN public.properties p ON p.id = e.property_id
    LEFT JOIN LATERAL (
      SELECT bool_or(x.ok) AS any_ok,
             (array_agg(array_to_string(x.reasons, '، ') ORDER BY x.checked_at DESC) FILTER (WHERE NOT x.ok))[1] AS bad
        FROM crm_repair_private.video_publish_gate x
       WHERE x.property_id = e.property_id
         AND (x.platform = e.channel OR (e.channel = 'youtube' AND x.platform = 'youtube_shorts'))
         AND x.checked_at BETWEEN coalesce(e.published_at, e.created_at) - interval '24 hours' AND coalesce(e.published_at, e.created_at) + interval '1 hour'
    ) g ON true
   WHERE e.channel IN ('instagram', 'facebook', 'youtube') AND e.event_type = 'publish'
     AND coalesce(e.published_at, e.created_at) > now() - make_interval(days => p_days)
     AND e.created_at > timestamptz '2026-12-06 14:00+00'   -- the gate exists from here; older posts are history
     AND NOT coalesce(g.any_ok, false)
     AND coalesce(e.notes, '') !~ 'ممول'        -- paid ads are not reels we post
$function$;
REVOKE ALL ON FUNCTION crm_repair_private.video_gate_misses(int) FROM PUBLIC, anon, authenticated;

-- add the line to the daily consistency check without retyping the whole function
DO $do$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
  IF position('video_published_without_gate' IN v_def) = 0 THEN
    v_def := regexp_replace(v_def, 'END \$function\$\s*$',
      $add$  -- r. SQL235: a reel (IG/FB/YouTube) published without a passing pre-publish gate (9.18: under 3:00, caption rules)
  RETURN QUERY
  SELECT 'video_published_without_gate', 'fix', count(*)::int,
         string_agg(left(coalesce(g.property_name, '؟'), 40) || ' ' || to_char(g.published_at AT TIME ZONE 'Asia/Muscat', 'DD Mon HH24:MI') || ': ' || g.why, ' | ')
    FROM crm_repair_private.video_gate_misses(3) g
  HAVING count(*) > 0;
END $function$
$add$);
    EXECUTE v_def;
  END IF;
END $do$;
