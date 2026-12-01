-- SQL191 (1 Dec 2026). Ahmed: «الزيارات نتائج هذا يتابعها العقل، لازم يتابع معاهم وش اللي صار … كل مرة نجلس نعيد هذا الكلام».
-- What we found: the agent DOES ask «كيف شفت الفيلا ؟» after every booked visit (whatsapp_visit_followups, step 1 sent). The
-- visits with no result are the clients who did not answer that question: the second WhatsApp nudge is stopped by the reviewer
-- («انسأل وما رد»), nobody calls, and the visit stays «scheduled» for ever. Rulebook 3.23 already says «ما ردوا على الواتساب: مرام
-- تتصل», but nothing wrote that call into her list.
-- This change: a visit whose day passed, whose question was sent 20+ hours ago and got no word back, becomes a call in Maram's
-- list (source visit_no_reply, at most 2 calls per visit, never beside another open task for the same person today). Her result
-- is written on the visit itself (done + liked / done + not liked / no_show), so the visit never stays without a result.
-- Rollback: 191-visit-no-reply-to-maram.rollback.sql
CREATE OR REPLACE FUNCTION crm_repair_private.visit_no_reply_tick(p_dry boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date;
  v_maram uuid := 'cffb3a2a-8412-4505-a2d2-a289c690a644';
  v_out jsonb := '[]'::jsonb; r record; v_phone text; v_name text; v_n int := 0;
BEGIN
  FOR r IN
    SELECT v.id AS vid, v.company_id, v.client_id, c.name AS cname, c.phone, coalesce(p.title, 'العقار') AS pname, p.price, p.area, p.type AS ptype, v.viewing_date,
           f.sent_at, f.conversation_id AS conv,
           (SELECT count(*) FROM public.whatsapp_automation_events e WHERE e.action_type = 'visit_no_reply' AND e.payload->>'viewing_id' = v.id::text) AS tries
      FROM public.viewings v
      JOIN public.clients c ON c.id = v.client_id
      LEFT JOIN public.properties p ON p.id = v.property_id
      JOIN LATERAL (SELECT x.sent_at, x.conversation_id FROM public.whatsapp_visit_followups x
                     WHERE x.viewing_id = v.id AND x.status = 'sent' ORDER BY x.sent_at DESC LIMIT 1) f ON true
     WHERE coalesce(v.archived, false) = false AND v.status = 'scheduled'
       AND v.viewing_date BETWEEN v_today - 10 AND v_today - 1
       AND f.sent_at < now() - interval '20 hours'
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m JOIN public.whatsapp_conversations wc ON wc.id = m.conversation_id
                        WHERE wc.client_id = v.client_id AND m.direction = 'inbound' AND m.created_at > f.sent_at)
     ORDER BY v.viewing_date
  LOOP
    v_phone := right(regexp_replace(coalesce(r.phone, ''), '\D', '', 'g'), 8);
    CONTINUE WHEN v_phone = '' OR r.tries >= 2;
    -- one call a day per person, and not again the day after a «ما رد»
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.phone = v_phone AND t.task_date = v_today AND t.status = 'todo');
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.phone = v_phone AND t.source = 'visit_no_reply' AND t.task_date >= v_today - 1);
    -- a person Ahmed closed stays closed (rulebook 1.18)
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.phone = v_phone AND t.result_key = 'closed_by_ahmed' AND t.done_at > now() - interval '7 days');
    v_name := coalesce(nullif(regexp_replace(coalesce(r.cname, ''), '\s+', ' ', 'g'), ''), 'زائر');
    v_out := v_out || jsonb_build_object('viewing_id', r.vid, 'name', v_name, 'phone', v_phone, 'property', r.pname, 'day', r.viewing_date, 'try', r.tries + 1);
    IF NOT p_dry THEN
      INSERT INTO public.crm_day_tasks (company_id, task_date, assignee, sort, priority, kind, time_hint, est_minutes, person_name, phone, title, topic,
                                        last_happened, goal, say_text, if_then, wa_text, results, property_label, client_id, conversation_id, status, source)
      VALUES (r.company_id, v_today, v_maram, 45, 'normal', 'call', 'اليوم (لو ما رد: بعد العصر)', 5, v_name, v_phone,
              'حجز زيارة وما رد على سؤالنا بعدها: اسأليه زار ولا لا وإيش رأيه',
              r.pname,
              format('حجز زيارة يوم %s. العقل سأله بالواتساب «كيف شفت» يوم %s وما رد. %s', to_char(r.viewing_date, 'DD/MM'), to_char(r.sent_at AT TIME ZONE 'Asia/Muscat', 'DD/MM'),
                     CASE WHEN r.tries = 1 THEN 'هذا ثاني اتصال (الأول ما رد).' ELSE 'العقل ما يقدر يكمل: الزبون ما يرد على الواتساب.' END),
              'تعرفين: زار العقار ولا لا؟ ولو زار: عجبه ولا لا وليش؟ ولو ما زار: متى يبي يزور؟',
              format('السلام عليكم، معك مرام من أبناء حبيب للعقارات. حبينا نسألك عن %s اللي حجزت تشوفها%s، قدرت تزورها ؟',
                     CASE WHEN r.ptype IN ('villa', 'twin_villa') THEN 'الفيلا' WHEN r.ptype IN ('apartment', 'flat') THEN 'الشقة' WHEN r.ptype = 'resthouse' THEN 'الاستراحة' ELSE 'العقار' END,
                     coalesce(' في ' || nullif(r.area, ''), '')),
              '[{"if":"لو قال زرتها وعجبتني","then":"اسأليه إيش باقي عشان يقرر، واعزميه المكتب نتكلم في التفاصيل"},{"if":"لو قال زرتها وما عجبتني","then":"اسأليه ليش بالضبط (السعر، الموقع، المساحة)، وإيش يدور عليه، واكتبيه"},{"if":"لو قال ما زرت","then":"اسأليه متى يناسبه يزور، واكتبي اليوم والوقت"},{"if":"لو سأل عن آخر سعر","then":"قولي: بالنسبة للسعر نتكلم فيه في المكتب، متى يناسبك تمر علينا ؟"}]'::jsonb,
              NULL,
              '[{"key":"liked","label":"🙂 زار وعجبه (اكتبي إيش باقي)","hot":true},{"key":"not_liked","label":"❌ زار وما عجبه (اكتبي ليش)"},{"key":"not_visited","label":"🚫 ما زار (اكتبي متى يبي)"},{"key":"no_answer","label":"📵 ما رد"}]'::jsonb,
              r.pname, r.client_id, r.conv, 'todo', 'visit_no_reply');
      INSERT INTO public.whatsapp_automation_events (company_id, conversation_id, client_id, action_type, status, applied_at, reason, payload)
      VALUES (r.company_id, r.conv, r.client_id, 'visit_no_reply', 'applied', now(), 'maram', jsonb_build_object('viewing_id', r.vid, 'try', r.tries + 1));
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('dry', p_dry, 'added', v_n, 'cases', v_out);
END $fn$;
REVOKE ALL ON FUNCTION crm_repair_private.visit_no_reply_tick(boolean) FROM PUBLIC, anon, authenticated;

-- Maram's result is written on the visit
CREATE OR REPLACE FUNCTION crm_repair_private.visit_no_reply_result()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_vid uuid; v_note text;
BEGIN
  IF NEW.source IS DISTINCT FROM 'visit_no_reply' OR NEW.status <> 'done' OR OLD.status = 'done' OR NEW.result_key IS NULL THEN RETURN NEW; END IF;
  SELECT (e.payload->>'viewing_id')::uuid INTO v_vid FROM public.whatsapp_automation_events e
   WHERE e.action_type = 'visit_no_reply' AND e.client_id = NEW.client_id ORDER BY e.applied_at DESC LIMIT 1;
  IF v_vid IS NULL THEN RETURN NEW; END IF;
  v_note := left(concat_ws(' ', 'اتصال مرام ' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'DD/MM') || ':', coalesce(NEW.result_label, NEW.result_key), nullif(NEW.result_note, '')), 500);
  BEGIN
    IF NEW.result_key = 'liked' THEN
      UPDATE public.viewings SET status = 'done', liked = true, outcome_note = v_note WHERE id = v_vid AND status = 'scheduled';
    ELSIF NEW.result_key = 'not_liked' THEN
      UPDATE public.viewings SET status = 'done', liked = false, outcome_note = v_note WHERE id = v_vid AND status = 'scheduled';
    ELSIF NEW.result_key = 'not_visited' THEN
      UPDATE public.viewings SET status = 'no_show', outcome_note = v_note WHERE id = v_vid AND status = 'scheduled';
    ELSE
      UPDATE public.viewings SET outcome_note = v_note WHERE id = v_vid AND status = 'scheduled';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'visit_no_reply_result: viewing % not updated: %', v_vid, SQLERRM;  -- her task still closes
  END;
  RETURN NEW;
END $fn$;
CREATE OR REPLACE TRIGGER crm_day_task_visit_result AFTER UPDATE OF status ON public.crm_day_tasks
  FOR EACH ROW EXECUTE FUNCTION crm_repair_private.visit_no_reply_result();

-- every morning 7:25 Muscat (after the 7:12 list), Saturday to Thursday
SELECT cron.schedule('visit_no_reply_tick', '25 3 * * 0-4,6', $$ select crm_repair_private.visit_no_reply_tick(); $$);
