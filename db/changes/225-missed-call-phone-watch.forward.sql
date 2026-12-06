-- SQL225 (6 Dec 2026, Ahmed: «اللي يتصل توصله رسالة إذا ما ردينا عليه، هل النظام هذا لا زال شغال … بعد ما نقلنا الرقم بركاء لتلفون مسقط؟»)
-- Found: after the SIM / WhatsApp move (3–4 Dec) no office phone reported a single missed call (last row 3 Dec 20:00 Muscat;
-- the Muscat handset stopped pinging after 4 Dec 07:50) and nothing noticed it. Rania called Saturday 5 Dec and got no message.
-- 1. a watch: a phone that stops pinging, or no missed call reported for 48 hours, is a «fix» line in consistency_check and
--    one alert a day to Ahmed (Sun–Thu noon), from the alert line (rulebook 1.21) through the existing notify_owner.
-- 2. crm_missed_call_alert_owner(): the missed-call function's «📞 اتصال فايت يحتاجك الحين» alert leaves from the Muscat
--    alert line like every other alert (it used to go straight from Barka, against 1.21).
-- 3. missed_call_devices.retired_at: a phone no longer in use stops counting for the watch.

ALTER TABLE crm_repair_private.missed_call_devices ADD COLUMN IF NOT EXISTS retired_at timestamptz;

CREATE TABLE IF NOT EXISTS crm_repair_private.missed_call_watch_log (
  day date PRIMARY KEY,
  company_id uuid NOT NULL,
  detail text,
  sent_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE crm_repair_private.missed_call_watch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_repair_private.missed_call_watch_log FROM PUBLIC, anon, authenticated;

-- what is wrong right now (empty = healthy). Phones: active device silent > 26 h. Calls: none reported in 48 h (test rows excluded).
CREATE OR REPLACE FUNCTION crm_repair_private.missed_call_watch_status()
 RETURNS TABLE(company_id uuid, problem text, detail text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT d.company_id, 'phone_silent',
         d.label || ': آخر إشارة ' || coalesce(to_char(d.last_seen_at AT TIME ZONE 'Asia/Muscat', 'DD Mon HH24:MI'), 'أبداً')
    FROM crm_repair_private.missed_call_devices d
   WHERE d.retired_at IS NULL AND (d.last_seen_at IS NULL OR d.last_seen_at < now() - interval '26 hours')
  UNION ALL
  SELECT c.company_id, 'no_calls_48h',
         'آخر مكالمة فايتة وصلت النظام ' || coalesce((SELECT to_char(max(m.called_at) AT TIME ZONE 'Asia/Muscat', 'DD Mon HH24:MI')
                                                       FROM public.crm_missed_calls m
                                                      WHERE m.company_id = c.company_id AND coalesce(m.wa_reason, '') NOT LIKE 'test%'), 'أبداً')
    FROM (SELECT DISTINCT d.company_id FROM crm_repair_private.missed_call_devices d WHERE d.retired_at IS NULL) c
   WHERE NOT EXISTS (SELECT 1 FROM public.crm_missed_calls m
                      WHERE m.company_id = c.company_id AND m.called_at > now() - interval '48 hours'
                        AND coalesce(m.wa_reason, '') NOT LIKE 'test%');
$$;
REVOKE ALL ON FUNCTION crm_repair_private.missed_call_watch_status() FROM PUBLIC, anon, authenticated;

-- one alert a day to Ahmed when something is wrong (cron Sun–Thu 12:00 Muscat)
CREATE OR REPLACE FUNCTION crm_repair_private.missed_call_watch()
 RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE x record; v_day date := (now() AT TIME ZONE 'Asia/Muscat')::date; n integer := 0;
BEGIN
  IF NOT coalesce((SELECT r.missed_call_auto FROM public.whatsapp_automation_runtime r LIMIT 1), false) THEN RETURN 0; END IF;
  FOR x IN SELECT s.company_id, string_agg(s.detail, E'\n' ORDER BY s.problem) AS detail
             FROM crm_repair_private.missed_call_watch_status() s GROUP BY s.company_id LOOP
    INSERT INTO crm_repair_private.missed_call_watch_log (day, company_id, detail) VALUES (v_day, x.company_id, x.detail)
      ON CONFLICT (day) DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    PERFORM crm_repair_private.missed_call_notify(x.company_id, 'muscat',
      E'📵 تلفون المكتب ما يبلّغ عن المكالمات الفايتة\n' || x.detail
      || E'\nيعني اللي يتصل وما نرد عليه ما توصله رسالة الواتساب\nالحل في التلفون اللي فيه شريحة بركاء: افتح MacroDroid، لو طلع «Free days have expired» يعني الأيام المجانية خلصت ويحتاج Pro، وإلا تأكد إن الماكرو شغال والبطارية «غير مقيّد»، وجرّب «فحص يومي» بزر Test Macro',
      'missed_call_phone_silent:' || v_day);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION crm_repair_private.missed_call_watch() FROM PUBLIC, anon, authenticated;

-- the missed-call function's hot alert («📞 اتصال فايت يحتاجك الحين») goes through the alert line like every other alert
CREATE OR REPLACE FUNCTION public.crm_missed_call_alert_owner(p_company uuid, p_text text, p_key text)
 RETURNS text
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF p_company IS NULL OR coalesce(p_text, '') = '' THEN RETURN 'failed: empty'; END IF;
  PERFORM crm_repair_private.missed_call_notify(p_company, 'muscat', p_text, p_key);
  RETURN 'queued: alert_line';
END $$;
REVOKE ALL ON FUNCTION public.crm_missed_call_alert_owner(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_missed_call_alert_owner(uuid, text, text) TO service_role;

-- consistency_check gets line p (a fix line until a phone reports again)
DO $do$
DECLARE d text := pg_get_functiondef('crm_repair_private.consistency_check()'::regprocedure);
BEGIN
  IF strpos(d, 'missed_call_phone_silent') > 0 THEN RETURN; END IF;
  d := replace(d, E'END $function$',
$add$  -- p. SQL225: the office phone stopped reporting missed calls (the auto WhatsApp to callers silently stops)
  RETURN QUERY
  SELECT 'missed_call_phone_silent', 'fix', count(*)::int, string_agg(s.detail, ' | ')
    FROM crm_repair_private.missed_call_watch_status() s
  HAVING count(*) > 0;
END $function$$add$);
  EXECUTE d;
END $do$;

SELECT cron.schedule('missed_call_phone_watch', '0 8 * * 0-4', $$SELECT crm_repair_private.missed_call_watch();$$);

-- 6 Dec 02:00 Muscat (applied by hand, same thread): Ahmed confirmed the Barka SIM is now in the Muscat handset, whose MacroDroid
-- uses the muscat key. The key is remapped to the Barka line so nothing on the phone has to change; the old Barka handset
-- (no SIM since 3 Dec, still pinging) is retired so its pings cannot hide a dead phone. A call from Ahmed's or staff numbers
-- is ignored by crm_missed_call_plan (our_number), so a test is the «فحص يومي» ping, not a call from his phone.
UPDATE crm_repair_private.missed_call_devices SET line = 'barka', label = 'تلفون المكتب (شريحة بركاء، كان مسقط)' WHERE device = 'muscat';
UPDATE crm_repair_private.missed_call_devices SET retired_at = now(), label = 'تلفون بركاء القديم (بدون شريحة من 3 ديسمبر)' WHERE device = 'barka' AND retired_at IS NULL;

-- SQL225b (6 Dec 2026 ~6 AM Muscat, applied by hand): Ahmed's test number 91211169 (whatsapp_automation_runtime.approver_phone)
-- is treated as a normal customer by crm_missed_call_plan, so a missed call from it tests the real path. Office routes and staff
-- profiles stay ignored (our_number). Patched in place:
DO $$ DECLARE d text := pg_get_functiondef('public.crm_missed_call_plan(text,text,boolean)'::regprocedure); o text :=
'     OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.company_id = d.company_id AND public.normalize_crm_phone(p.phone) = v_phone)
     OR EXISTS (SELECT 1 FROM public.whatsapp_automation_runtime r WHERE r.company_id = d.company_id AND public.normalize_crm_phone(r.approver_phone) = v_phone) THEN';
BEGIN
  IF strpos(d, o) = 0 THEN RETURN; END IF;
  d := replace(d, o, '     OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.company_id = d.company_id AND public.normalize_crm_phone(p.phone) = v_phone) THEN
    -- SQL225b (6 Dec 2026, Ahmed): the approver / test number 91211169 is treated as a normal customer, so a missed call from it tests the real path');
  EXECUTE d;
END $$;
