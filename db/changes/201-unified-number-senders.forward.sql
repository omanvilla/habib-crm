-- SQL201 (3 Dec 2026): one office number, part 2 (R158, rulebook 3.37). Ahmed 3 Dec 8:16 AM: «رقم موحد كامل … كل الاستفسارات
-- تكون على رقم واحد». The reply agent already answers on Barka only (v141). This makes the queued senders (whatsapp-outreach,
-- whatsapp-sold-notify, whatsapp-visit-followup-auto) send from Barka 92344273 too: a row queued for a Muscat chat is moved to
-- the client's Barka chat (made if missing). The senders then choose text or template by THAT chat's 24 hours, so a client who
-- never wrote to Barka gets the approved template from Barka. Nothing is deleted; the Muscat chats stay as they are.
-- Rollback: db/changes/201-unified-number-senders.rollback.sql (puts the trigger switch off and the two transfer functions back).

-- 1. the client's Barka chat for a Muscat chat (same customer_wa_id), made like crm_branch_transfer_target makes one
CREATE OR REPLACE FUNCTION public.crm_unified_conversation(p_conversation uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c record; v_to record; v_id uuid;
BEGIN
  SELECT * INTO c FROM public.whatsapp_conversations WHERE id = p_conversation;
  IF c.id IS NULL THEN RETURN NULL; END IF;
  IF c.route_key IS DISTINCT FROM 'muscat' THEN RETURN c.id; END IF;
  SELECT * INTO v_to FROM public.company_lead_routes r WHERE r.company_id = c.company_id AND r.route_key = 'barka' AND r.is_active;
  IF v_to.meta_phone_number_id IS NULL OR coalesce(c.customer_wa_id, '') = '' THEN RETURN NULL; END IF;
  SELECT wc.id INTO v_id FROM public.whatsapp_conversations wc
   WHERE wc.company_id = c.company_id AND wc.meta_phone_number_id = v_to.meta_phone_number_id AND wc.customer_wa_id = c.customer_wa_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.whatsapp_conversations (company_id, client_id, route_key, assigned_to, meta_phone_number_id, inbound_number,
      customer_wa_id, customer_phone, customer_name, status, unread_count)
  VALUES (c.company_id, c.client_id, 'barka', v_to.assigned_to, v_to.meta_phone_number_id, v_to.whatsapp_number,
      c.customer_wa_id, coalesce(c.customer_phone, '+' || c.customer_wa_id), c.customer_name, 'open', 0)
  ON CONFLICT (company_id, meta_phone_number_id, customer_wa_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT wc.id INTO v_id FROM public.whatsapp_conversations wc
     WHERE wc.company_id = c.company_id AND wc.meta_phone_number_id = v_to.meta_phone_number_id AND wc.customer_wa_id = c.customer_wa_id;
  END IF;
  RETURN v_id;
END
$function$;
REVOKE ALL ON FUNCTION public.crm_unified_conversation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_unified_conversation(uuid) TO service_role;

-- 2. the switch (one place to turn part 2 off) and the row trigger. Named to fire after keep_review_decision (triggers fire
-- in name order), so a row that trigger drops never makes a Barka chat.
CREATE OR REPLACE FUNCTION public.crm_unified_number_on()
 RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$ SELECT true $function$;

CREATE OR REPLACE FUNCTION public.crm_unified_route_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_conv uuid;
BEGIN
  IF NOT public.crm_unified_number_on() OR NEW.route_key IS DISTINCT FROM 'muscat' THEN RETURN NEW; END IF;
  -- a finished row stays as it was (history)
  IF NEW.status IN ('sent', 'skipped', 'failed', 'stopped', 'cancelled', 'rejected', 'done', 'superseded') THEN RETURN NEW; END IF;
  -- a preview row (dry run) is never sent: no Barka chat is made for it
  IF coalesce((to_jsonb(NEW)->>'dry_run')::boolean, false) THEN RETURN NEW; END IF;
  -- a transfer TO the Muscat number has no meaning any more: crm_branch_transfer_target never sends it (below)
  IF TG_TABLE_NAME = 'whatsapp_outreach_queue' THEN
    IF to_jsonb(NEW)->>'kind' = 'branch_transfer' THEN RETURN NEW; END IF; -- to_jsonb: the visit table has no «kind»
  END IF;
  IF NEW.conversation_id IS NOT NULL THEN
    v_conv := public.crm_unified_conversation(NEW.conversation_id);
    IF v_conv IS NULL THEN RETURN NEW; END IF; -- no Barka route: the sender's own route checks stop it
    NEW.conversation_id := v_conv;
  END IF;
  NEW.route_key := 'barka';
  -- a visit row keeps the template chosen for Muscat (e.g. visit_followup_3_ar_v3 is Muscat only): pick Barka's
  IF TG_TABLE_NAME = 'whatsapp_visit_followups' AND NEW.template_name IS NOT NULL THEN
    NEW.template_name := public.crm_visit_followup_template((to_jsonb(NEW)->>'step')::int, 'barka');
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE TRIGGER unified_number_route BEFORE INSERT OR UPDATE OF route_key, conversation_id, status
  ON public.whatsapp_outreach_queue FOR EACH ROW EXECUTE FUNCTION public.crm_unified_route_row();
CREATE OR REPLACE TRIGGER unified_number_route BEFORE INSERT OR UPDATE OF route_key, conversation_id, status
  ON public.whatsapp_visit_followups FOR EACH ROW EXECUTE FUNCTION public.crm_unified_route_row();

-- 3. no new transfer to the Muscat number, and the one waiting is never sent (it stays as it is, Ahmed sees it)
CREATE OR REPLACE FUNCTION public.crm_branch_transfer_queue(p_conversation uuid, p_to_route text, p_area text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  c record; cl record; v_to record; v_area text; v_branch text; v_text text; v_target uuid; v_id uuid; v_phone text;
BEGIN
  IF public.crm_unified_number_on() AND p_to_route = 'muscat' THEN RETURN jsonb_build_object('ok', false, 'reason', 'unified_number'); END IF;
  SELECT * INTO c FROM public.whatsapp_conversations WHERE id = p_conversation;
  IF c.id IS NULL OR c.client_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_conversation'); END IF;
  IF c.route_key NOT IN ('muscat','barka') OR p_to_route NOT IN ('muscat','barka') OR p_to_route = c.route_key THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_route');
  END IF;
  SELECT * INTO cl FROM public.clients WHERE id = c.client_id;
  v_phone := regexp_replace(coalesce(cl.phone_normalized, cl.phone, ''), '\D', '', 'g');
  IF cl.id IS NULL OR coalesce(cl.archived, false) OR v_phone = '' THEN RETURN jsonb_build_object('ok', false, 'reason', 'client'); END IF;
  -- the two company numbers never message each other
  IF EXISTS (SELECT 1 FROM public.company_lead_routes r WHERE r.company_id = c.company_id
              AND regexp_replace(coalesce(r.whatsapp_number, ''), '\D', '', 'g') = v_phone) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'company_number');
  END IF;
  SELECT * INTO v_to FROM public.company_lead_routes r WHERE r.company_id = c.company_id AND r.route_key = p_to_route AND r.is_active;
  IF v_to.route_key IS NULL OR v_to.meta_phone_number_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'route_not_ready'); END IF;
  IF EXISTS (SELECT 1 FROM public.whatsapp_outreach_queue q WHERE q.client_id = c.client_id AND q.kind = 'branch_transfer'
              AND q.route_key = p_to_route AND q.status IN ('pending','approved','sent') AND q.created_at > now() - interval '30 days') THEN
    RETURN jsonb_build_object('ok', true, 'queued', false, 'reason', 'already');
  END IF;
  v_branch := CASE p_to_route WHEN 'muscat' THEN 'مسقط' ELSE 'بركاء' END;
  -- a short place name only (no punctuation, at most 40 characters); without one the branch's name
  v_area := left(btrim(regexp_replace(coalesce(p_area, ''), '[^ء-ي٠-٩A-Za-z0-9 ]', ' ', 'g')), 40);
  v_area := regexp_replace(v_area, '\s+', ' ', 'g');
  IF v_area = '' THEN v_area := v_branch; END IF;
  v_text := 'السلام عليكم بخصوص استفسارك عن عقار في ' || v_area || ' هذا رقم فرع ' || v_branch || ' المسؤول عن المنطقة تقدر تكمل معنا هنا';
  SELECT wc.id INTO v_target FROM public.whatsapp_conversations wc
   WHERE wc.company_id = c.company_id AND wc.meta_phone_number_id = v_to.meta_phone_number_id AND wc.customer_wa_id = v_phone LIMIT 1;
  INSERT INTO public.whatsapp_outreach_queue (company_id, kind, client_id, conversation_id, source_conversation_id, route_key, step, status,
      approved_at, template_name, template_params, messages, summary)
  VALUES (c.company_id, 'branch_transfer', c.client_id, v_target, c.id, p_to_route, 'branch_transfer', 'approved', now(),
      'branch_transfer_ar_v1', jsonb_build_array(v_area, v_branch), jsonb_build_array(v_text),
      'كلم رقم ' || CASE c.route_key WHEN 'muscat' THEN 'مسقط' ELSE 'بركاء' END || ' عن ' || v_area)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'queued', true, 'id', v_id);
END
$function$;

CREATE OR REPLACE FUNCTION public.crm_branch_transfer_target(p_queue uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE q record; cl record; v_to record; v_phone text; v_id uuid;
BEGIN
  SELECT * INTO q FROM public.whatsapp_outreach_queue WHERE id = p_queue AND kind = 'branch_transfer' AND status = 'approved';
  IF q.id IS NULL THEN RETURN NULL; END IF;
  -- SQL201: nothing goes out from the Muscat number any more (one office number)
  IF public.crm_unified_number_on() AND q.route_key = 'muscat' THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m WHERE m.conversation_id = q.source_conversation_id
                  AND m.direction = 'outbound' AND m.message_timestamp >= q.created_at - interval '1 minute') THEN
    IF q.created_at < now() - interval '24 hours' THEN
      UPDATE public.whatsapp_outreach_queue SET status = 'skipped', reason = 'source_reply_not_sent' WHERE id = q.id;
    END IF;
    RETURN NULL;
  END IF;
  IF q.conversation_id IS NOT NULL THEN RETURN q.conversation_id; END IF;
  SELECT * INTO cl FROM public.clients WHERE id = q.client_id;
  v_phone := regexp_replace(coalesce(cl.phone_normalized, cl.phone, ''), '\D', '', 'g');
  SELECT * INTO v_to FROM public.company_lead_routes r WHERE r.company_id = q.company_id AND r.route_key = q.route_key AND r.is_active;
  IF v_phone = '' OR v_to.meta_phone_number_id IS NULL THEN RETURN NULL; END IF;
  SELECT wc.id INTO v_id FROM public.whatsapp_conversations wc
   WHERE wc.company_id = q.company_id AND wc.meta_phone_number_id = v_to.meta_phone_number_id AND wc.customer_wa_id = v_phone;
  IF v_id IS NULL THEN
    INSERT INTO public.whatsapp_conversations (company_id, client_id, route_key, assigned_to, meta_phone_number_id, inbound_number,
        customer_wa_id, customer_phone, customer_name, status, unread_count)
    VALUES (q.company_id, q.client_id, q.route_key, v_to.assigned_to, v_to.meta_phone_number_id, v_to.whatsapp_number,
        v_phone, '+' || v_phone, cl.name, 'open', 0)
    ON CONFLICT (company_id, meta_phone_number_id, customer_wa_id) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT wc.id INTO v_id FROM public.whatsapp_conversations wc
       WHERE wc.company_id = q.company_id AND wc.meta_phone_number_id = v_to.meta_phone_number_id AND wc.customer_wa_id = v_phone;
    END IF;
  END IF;
  UPDATE public.whatsapp_outreach_queue SET conversation_id = v_id WHERE id = q.id;
  RETURN v_id;
END
$function$;

-- 4. the rows still waiting for Ahmed's review on a Muscat chat move to Barka through the trigger (they still need his OK).
-- Not moved: the transfer row (never sent, above) and two «approved» sold notices from 9 Nov that never went out
-- (template_pending on Muscat): on Barka the template is approved, so moving them would send a month-old notice at once.
UPDATE public.whatsapp_outreach_queue SET route_key = route_key
 WHERE route_key = 'muscat' AND status = 'pending' AND kind <> 'branch_transfer';
UPDATE public.whatsapp_visit_followups SET route_key = route_key
 WHERE route_key = 'muscat' AND status IN ('awaiting_approval', 'pending');
