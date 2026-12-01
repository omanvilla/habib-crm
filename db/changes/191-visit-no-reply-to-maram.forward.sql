-- SQL191 (1 Dec 2026). Ahmed: «الزيارات نتائج هذا يتابعها العقل، لازم يتابع معاهم وش اللي صار … كل مرة نجلس نعيد هذا الكلام».
-- What we found: the agent DOES ask «كيف شفت الفيلا ؟» after every booked visit (whatsapp_visit_followups, step 1 sent). The
-- visits with no result are the clients who did not answer that question: the second WhatsApp nudge is stopped by the reviewer
-- («انسأل وما رد»), nobody calls, and the visit stays «scheduled» for ever. Rulebook 3.23 already says «ما ردوا على الواتساب: مرام
-- تتصل», but nothing wrote that call into her list.
-- This change: a visit whose day passed, whose question was sent 20+ hours ago and got no word back, becomes a call in Maram's
-- list (source visit_no_reply; the task carries the visit's id). Her result is written on that visit (done + liked / done + not
-- liked / no_show). «ما رد» brings one more call two days later; after two «ما رد» the visit keeps a note saying so and stays
-- «scheduled» (we do not know if he went), and consistency_check keeps listing it.
-- Limits: a client who wrote anything after the question is left to the agent (no call); the 10-day window.
-- Review of 1 Dec: phones compared as 8 digits; tries = calls that really ended «ما رد»; an unopened task moves to today instead
-- of a second task; the result goes to the task's own visit; a corrected result is written again; a task closed by Ahmed writes
-- nothing; «liked» is not a «hot» result (crm_day_task_done wants a meeting place and time for hot results).
-- Rollback: 191-visit-no-reply-to-maram.rollback.sql
ALTER TABLE public.crm_day_tasks ADD COLUMN IF NOT EXISTS viewing_id uuid;
COMMENT ON COLUMN public.crm_day_tasks.viewing_id IS 'SQL191: the visit this call is about (source visit_no_reply)';

CREATE OR REPLACE FUNCTION crm_repair_private.visit_no_reply_tick(p_dry boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Muscat')::date;
  v_maram uuid := 'cffb3a2a-8412-4505-a2d2-a289c690a644';
  v_out jsonb := '[]'::jsonb; r record; v_phone text; v_name text; v_n int := 0; v_moved int := 0; v_noun text; v_area text; v_open uuid;
BEGIN
  FOR r IN
    SELECT v.id AS vid, v.company_id, v.client_id, c.name AS cname, c.phone, coalesce(p.title, 'العقار') AS pname, p.area, p.type AS ptype, v.viewing_date,
           f.sent_at, f.conversation_id AS conv,
           (SELECT count(*) FROM public.crm_day_tasks t WHERE t.viewing_id = v.id AND t.source = 'visit_no_reply' AND t.status = 'done' AND t.result_key = 'no_answer') AS tries,
           (SELECT max(t.task_date) FROM public.crm_day_tasks t WHERE t.viewing_id = v.id AND t.source = 'visit_no_reply' AND t.status = 'done') AS last_done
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
    -- a call that got a real answer is over; after «ما رد» the next call comes two days later
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE t.viewing_id = r.vid AND t.source = 'visit_no_reply' AND t.status = 'done' AND t.result_key IS DISTINCT FROM 'no_answer');
    CONTINUE WHEN r.last_done IS NOT NULL AND r.last_done >= v_today - 1;
    -- a person Ahmed closed stays closed (rulebook 1.18)
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = v_phone
                           AND t.result_key = 'closed_by_ahmed' AND t.done_at > now() - interval '7 days');
    -- her call for this visit is still open from an earlier day: it moves to today, no second task
    SELECT t.id INTO v_open FROM public.crm_day_tasks t WHERE t.viewing_id = r.vid AND t.source = 'visit_no_reply' AND t.status = 'todo' ORDER BY t.task_date DESC LIMIT 1;
    IF v_open IS NOT NULL THEN
      IF NOT p_dry THEN UPDATE public.crm_day_tasks SET task_date = v_today WHERE id = v_open AND task_date < v_today; IF FOUND THEN v_moved := v_moved + 1; END IF; END IF;
      CONTINUE;
    END IF;
    -- one call a day per person
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.crm_day_tasks t WHERE right(regexp_replace(coalesce(t.phone, ''), '\D', '', 'g'), 8) = v_phone
                           AND t.task_date = v_today AND t.status = 'todo');
    v_name := coalesce(nullif(regexp_replace(coalesce(r.cname, ''), '\s+', ' ', 'g'), ''), 'زائر');
    v_noun := CASE WHEN r.ptype IN ('villa', 'twin_villa') THEN 'الفيلا' WHEN r.ptype IN ('apartment', 'flat') THEN 'الشقة' WHEN r.ptype = 'resthouse' THEN 'الاستراحة' ELSE 'العقار' END;
    -- R44: «حي عاصم» is said «الرميس»
    v_area := CASE WHEN coalesce(r.area, '') ~ 'حي\s*عاصم' THEN 'الرميس' ELSE nullif(r.area, '') END;
    v_out := v_out || jsonb_build_object('viewing_id', r.vid, 'name', v_name, 'phone', v_phone, 'property', r.pname, 'day', r.viewing_date, 'try', r.tries + 1);
    IF NOT p_dry THEN
      INSERT INTO public.crm_day_tasks (company_id, task_date, assignee, sort, priority, kind, time_hint, est_minutes, person_name, phone, title, topic,
                                        last_happened, goal, say_text, if_then, wa_text, results, property_label, client_id, conversation_id, status, source, viewing_id)
      VALUES (r.company_id, v_today, v_maram, 45, 'normal', 'call', 'اليوم (لو ما رد: بعد العصر)', 5, v_name, v_phone,
              'حجز زيارة وما رد على سؤالنا بعدها: اسأليه زار ولا لا وإيش رأيه',
              r.pname,
              format('حجز زيارة يوم %s. العقل سأله بالواتساب «كيف شفت» يوم %s وما رد. %s', to_char(r.viewing_date, 'DD/MM'), to_char(r.sent_at AT TIME ZONE 'Asia/Muscat', 'DD/MM'),
                     CASE WHEN r.tries >= 1 THEN 'هذا ثاني اتصال (الأول ما رد).' ELSE 'العقل ما يقدر يكمل: الزبون ما يرد على الواتساب.' END),
              'تعرفين: زار العقار ولا لا؟ ولو زار: عجبه ولا لا وليش؟ ولو ما زار: متى يبي يزور؟',
              format('السلام عليكم، معك مرام من أبناء حبيب للعقارات. حبينا نسألك عن %s اللي حجزت تشوفها%s، قدرت تزورها ؟', v_noun, coalesce(' في ' || v_area, '')),
              '[{"if":"لو قال زرتها وعجبتني","then":"اسأليه إيش باقي عشان يقرر، واعزميه المكتب نتكلم في التفاصيل"},{"if":"لو قال زرتها وما عجبتني","then":"اسأليه ليش بالضبط (السعر، الموقع، المساحة)، وإيش يدور عليه، واكتبيه"},{"if":"لو قال ما زرت","then":"اسأليه متى يناسبه يزور، واكتبي اليوم والوقت"},{"if":"لو سأل عن آخر سعر","then":"قولي: بالنسبة للسعر نتكلم فيه في المكتب، متى يناسبك تمر علينا ؟"}]'::jsonb,
              NULL,
              '[{"key":"liked","label":"🙂 زار وعجبه (اكتبي إيش باقي)"},{"key":"not_liked","label":"❌ زار وما عجبه (اكتبي ليش)"},{"key":"not_visited","label":"🚫 ما زار (اكتبي متى يبي)"},{"key":"no_answer","label":"📵 ما رد"}]'::jsonb,
              r.pname, r.client_id, r.conv, 'todo', 'visit_no_reply', r.vid);
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('dry', p_dry, 'added', v_n, 'moved_to_today', v_moved, 'cases', v_out);
END $fn$;
REVOKE ALL ON FUNCTION crm_repair_private.visit_no_reply_tick(boolean) FROM PUBLIC, anon, authenticated;

-- Maram's result is written on the task's own visit. Nothing here can stop her from closing the task.
CREATE OR REPLACE FUNCTION crm_repair_private.visit_no_reply_result()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_note text; v_tries int;
BEGIN
  BEGIN
    IF NEW.source IS DISTINCT FROM 'visit_no_reply' OR NEW.viewing_id IS NULL OR NEW.status <> 'done'
       OR NEW.result_key IS NULL OR NEW.result_key NOT IN ('liked', 'not_liked', 'not_visited', 'no_answer')
       OR (OLD.status = 'done' AND OLD.result_key IS NOT DISTINCT FROM NEW.result_key AND OLD.result_note IS NOT DISTINCT FROM NEW.result_note) THEN
      RETURN NEW;
    END IF;
    v_note := left(concat_ws(' ', 'اتصال مرام ' || to_char(now() AT TIME ZONE 'Asia/Muscat', 'DD/MM') || ':', coalesce(NEW.result_label, NEW.result_key), nullif(NEW.result_note, '')), 500);
    -- only a visit still waiting, or one this trigger wrote before (a corrected result)
    IF NEW.result_key = 'liked' THEN
      UPDATE public.viewings SET status = 'done', liked = true, outcome_note = v_note WHERE id = NEW.viewing_id AND (status = 'scheduled' OR outcome_note LIKE 'اتصال مرام %');
    ELSIF NEW.result_key = 'not_liked' THEN
      UPDATE public.viewings SET status = 'done', liked = false, outcome_note = v_note WHERE id = NEW.viewing_id AND (status = 'scheduled' OR outcome_note LIKE 'اتصال مرام %');
    ELSIF NEW.result_key = 'not_visited' THEN
      UPDATE public.viewings SET status = 'no_show', liked = NULL, outcome_note = v_note WHERE id = NEW.viewing_id AND (status = 'scheduled' OR outcome_note LIKE 'اتصال مرام %');
    ELSE
      SELECT count(*) INTO v_tries FROM public.crm_day_tasks t WHERE t.viewing_id = NEW.viewing_id AND t.source = 'visit_no_reply' AND t.status = 'done' AND t.result_key = 'no_answer';
      UPDATE public.viewings SET outcome_note = left(v_note || CASE WHEN v_tries >= 2 THEN ' (ما رد على الواتساب ولا على اتصالين)' ELSE '' END, 500)
       WHERE id = NEW.viewing_id AND status = 'scheduled';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'visit_no_reply_result: viewing % not updated: %', NEW.viewing_id, SQLERRM;
  END;
  RETURN NEW;
END $fn$;
CREATE OR REPLACE TRIGGER crm_day_task_visit_result AFTER UPDATE ON public.crm_day_tasks
  FOR EACH ROW WHEN (NEW.source = 'visit_no_reply') EXECUTE FUNCTION crm_repair_private.visit_no_reply_result();

-- every morning 7:25 Muscat (after the 7:12 list), Saturday to Thursday
SELECT cron.schedule('visit_no_reply_tick', '25 3 * * 0-4,6', $$ select crm_repair_private.visit_no_reply_tick(); $$);
