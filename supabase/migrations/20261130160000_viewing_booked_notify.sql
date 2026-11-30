-- SQL184 (30 Nov 2026, Ahmed: «خلي كلاود كان يحجز لهم موعد، بس يخبرنا انه في زبون بيروح وكذا، يوصلنا يعني بالتوقيت … نحن ما
-- نقدر كلنا نكون عند فيلا واحدة»). Every visit the reply agent books (viewings.created_via = 'whatsapp_ai') sends Ahmed ONE WhatsApp
-- with the buyer, the property and the time; a later change of day / time, or a cancel / postpone, sends one more line. Owners
-- recorded as visiting their own property are skipped. Nothing goes to customers. Cron every 10 minutes 7 AM – 10 PM Muscat.
-- State: whatsapp_automation_events action_type 'viewing_notice', payload.sig = date|time|status of the last notice.
-- p_dry = true returns the texts only. Rollback: db/changes/184-viewing-booked-notify.rollback.sql
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION crm_repair_private.viewing_booked_notify_tick(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record; v_out jsonb := '[]'::jsonb; v_text text; v_when text; v_sig text; v_head text; v_n int := 0;
  v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date;
  v_hour int := extract(hour FROM now() AT TIME ZONE 'Asia/Muscat');
BEGIN
  IF NOT p_dry AND (v_hour < 7 OR v_hour >= 22) THEN RETURN jsonb_build_object('skipped', 'hours'); END IF;
  FOR r IN
    SELECT v.id, v.company_id, v.client_id, v.viewing_date, v.viewing_time, v.status, v.created_at, v.updated_at,
           coalesce(nullif(p.internal_name, ''), nullif(p.title, ''), p.area) AS pname, p.visit_method,
           regexp_replace(coalesce(nullif(cl.name, ''), 'زبون'), '\s+', ' ', 'g') AS cname, right(regexp_replace(coalesce(cl.phone, ''), '\D', '', 'g'), 8) AS phone,
           coalesce(c.route_key, 'barka') AS route_key,
           (SELECT e.payload->>'sig' FROM public.whatsapp_automation_events e WHERE e.action_type = 'viewing_notice'
             AND e.payload->>'viewing_id' = v.id::text ORDER BY e.created_at DESC LIMIT 1) AS last_sig,
           (SELECT left(regexp_replace(coalesce(m.transcript, m.body, ''), '\s+', ' ', 'g'), 120) FROM public.whatsapp_messages m
             WHERE m.conversation_id = c.id AND m.direction = 'inbound' ORDER BY m.message_timestamp DESC LIMIT 1) AS last_in
      FROM public.viewings v
      JOIN public.properties p ON p.id = v.property_id
      JOIN public.clients cl ON cl.id = v.client_id
      LEFT JOIN LATERAL (SELECT c.* FROM public.whatsapp_conversations c WHERE c.client_id = v.client_id AND c.ignored_at IS NULL
                          ORDER BY c.last_inbound_at DESC NULLS LAST LIMIT 1) c ON true
     WHERE v.created_via = 'whatsapp_ai' AND NOT coalesce(v.archived, false)
       AND v.viewing_date >= v_today
       -- new bookings of the last 3 days, and any booking already notified (so a later change or cancel still reaches Ahmed)
       AND (v.created_at > now() - interval '3 days'
            OR EXISTS (SELECT 1 FROM public.whatsapp_automation_events e0 WHERE e0.action_type = 'viewing_notice' AND e0.client_id = v.client_id
                        AND e0.payload->>'viewing_id' = v.id::text))
       AND p.owner_client_id IS DISTINCT FROM v.client_id
       AND NOT EXISTS (SELECT 1 FROM public.properties x WHERE x.owner_client_id = v.client_id)
     ORDER BY v.created_at
  LOOP
    v_sig := r.viewing_date || '|' || coalesce(r.viewing_time::text, '') || '|' || r.status;
    CONTINUE WHEN r.last_sig = v_sig;
    -- first notice only for a live booking, made in the last 2 hours (no flood of old ones on the first run)
    CONTINUE WHEN r.last_sig IS NULL AND (r.status NOT IN ('scheduled', 'confirmed') OR r.created_at < now() - interval '2 hours'
                  -- a visit whose hour passed more than an hour ago is not news any more
                  OR r.viewing_date + coalesce(r.viewing_time, '23:59') < (now() AT TIME ZONE 'Asia/Muscat') - interval '1 hour');
    -- after a notice: only a real change of day / time, or a cancel / postpone (done / no_show are not news here)
    CONTINUE WHEN r.last_sig IS NOT NULL AND r.status IN ('done', 'completed', 'no_show')
                  AND split_part(r.last_sig, '|', 1) || '|' || split_part(r.last_sig, '|', 2) = r.viewing_date || '|' || coalesce(r.viewing_time::text, '');
    CONTINUE WHEN r.last_sig IS NOT NULL AND split_part(r.last_sig, '|', 3) IN ('cancelled', 'postponed') AND r.status IN ('cancelled', 'postponed');
    v_when := CASE WHEN r.viewing_date = v_today THEN 'اليوم' WHEN r.viewing_date = v_today + 1 THEN 'باكر'
                   ELSE 'يوم ' || to_char(r.viewing_date, 'DD/MM') END
      || CASE WHEN r.viewing_time IS NULL THEN ' (بدون ساعة' || CASE WHEN r.visit_method = 'open' THEN '، الفيلا مفتوحة' ELSE '' END || ')'
              -- the agent writes «now» as the booking minute + 4 h (Muscat): he said he is going right away
              WHEN r.viewing_date = v_today AND abs(extract(epoch FROM (r.viewing_date + r.viewing_time) - (r.created_at AT TIME ZONE 'Asia/Muscat'))) < 600
                THEN ' الحين (قال إنه رايح)'
              ELSE ' الساعة ' || ltrim(to_char(r.viewing_time, 'HH12:MI'), '0')
                   || CASE WHEN r.viewing_time < '12:00' THEN ' الصبح' WHEN r.viewing_time < '15:00' THEN ' الظهر' WHEN r.viewing_time < '18:00' THEN ' العصر' ELSE ' المسا' END END;
    v_head := CASE WHEN r.last_sig IS NULL THEN '📅 زيارة جديدة حجزها العقل'
                   WHEN r.status IN ('cancelled', 'postponed') THEN '❌ انلغت زيارة'
                   ELSE '🔁 تغيّر موعد زيارة' END;
    v_text := v_head || E'\n' || r.cname || ' · ' || r.phone || E'\n' || r.pname || E'\n'
      || CASE WHEN r.status IN ('cancelled', 'postponed') THEN 'كانت ' ELSE '' END || v_when
      || coalesce(E'\n' || 'آخر رسالة: «' || nullif(r.last_in, '') || '»', '');
    v_out := v_out || jsonb_build_object('viewing', r.id, 'text', v_text);
    v_n := v_n + 1;
    IF NOT p_dry THEN
      INSERT INTO public.whatsapp_automation_events (company_id, client_id, action_type, status, applied_at, reason, payload)
      VALUES (r.company_id, r.client_id, 'viewing_notice', 'applied', now(), CASE WHEN r.last_sig IS NULL THEN 'new' ELSE 'change' END,
              jsonb_build_object('viewing_id', r.id, 'sig', v_sig));
      PERFORM crm_repair_private.missed_call_notify(r.company_id, r.route_key, v_text, 'viewing_notice:' || r.id || ':' || v_sig);
    END IF;
    EXIT WHEN v_n >= 10;
  END LOOP;
  RETURN jsonb_build_object('dry', p_dry, 'notices', v_out);
END $function$;
REVOKE ALL ON FUNCTION crm_repair_private.viewing_booked_notify_tick(boolean) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'viewing_booked_notify';
-- every 10 minutes, 7 AM to 9:59 PM Muscat (03:00–17:59 UTC)
SELECT cron.schedule('viewing_booked_notify', '4,14,24,34,44,54 3-17 * * *', $c$ select crm_repair_private.viewing_booked_notify_tick(); $c$);
