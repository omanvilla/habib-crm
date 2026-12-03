-- SQL202 (3 Dec 2026, rulebook 1.19 / R158): investors use the unified Barka number.
-- Ahmed: «المستثمرين ما نقلتهم على رقم بركة كلهم، فهذا لازم يتعدل».
-- SQL32 forced the logical 'investment' route onto the Muscat line (transport_route_key='muscat').
-- Now the investment route always rides the Barka line. A stale settings page that still sends
-- 'muscat' is overridden, not refused, so saving the settings page can never move investors back.
-- No customer, conversation or message rows change (there are 0 investment conversations/requests today).
-- resolve_shared_whatsapp_business_route: an explicit investment request (route_key/branch_key
-- 'investment') makes the chat owner-private on Barka as it did on Muscat. Ordinary clients are untouched.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION crm_repair_private.guard_shared_reception_route()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF new.route_key='investment' THEN
  IF nullif(btrim(new.whatsapp_number),'') IS NOT NULL OR nullif(btrim(new.meta_phone_number_id),'') IS NOT NULL
   OR nullif(btrim(new.meta_waba_id),'') IS NOT NULL OR nullif(btrim(new.meta_login_configuration_id),'') IS NOT NULL
   OR (new.transport_route_key IS NOT NULL AND new.transport_route_key NOT IN ('muscat','barka')) THEN
   RAISE EXCEPTION 'investment_uses_unified_line' USING ERRCODE='23514';
  END IF;
  -- SQL202: the unified number (Barka 92344273) carries investors.
  new.transport_route_key:='barka';new.owner_only_inbox:=true;
  new.label:='المستثمرون (الرقم الموحد بركاء)';
  new.assigned_to:=crm_repair_private.investment_owner(new.company_id);
  IF new.assigned_to IS NULL THEN RAISE EXCEPTION 'investment_owner_not_configured' USING ERRCODE='23514';END IF;
 ELSIF new.transport_route_key IS NOT NULL THEN
  RAISE EXCEPTION 'ordinary_route_cannot_alias_another_branch' USING ERRCODE='23514';
 END IF;
 RETURN new;
END $fn$;
REVOKE ALL ON FUNCTION crm_repair_private.guard_shared_reception_route() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION crm_repair_private.resolve_shared_whatsapp_business_route(
 p_company_id uuid,p_physical_route_key text,p_customer_phone text,p_existing_conversation_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE physical public.company_lead_routes%ROWTYPE;existing public.whatsapp_conversations%ROWTYPE;
 phone_ text;private_ boolean:=false;owner_ uuid;assignee_ uuid;
BEGIN
 phone_:=public.normalize_crm_phone(p_customer_phone);
 IF p_company_id IS NULL OR phone_ IS NULL OR p_physical_route_key NOT IN('muscat','barka','general') THEN
  RAISE EXCEPTION 'whatsapp_business_route_invalid' USING ERRCODE='22023';
 END IF;
 SELECT * INTO physical FROM public.company_lead_routes r
 WHERE r.company_id=p_company_id AND r.route_key=p_physical_route_key AND r.is_active IS TRUE;
 IF NOT FOUND THEN RAISE EXCEPTION 'whatsapp_receiving_route_unavailable' USING ERRCODE='23514';END IF;
 IF p_existing_conversation_id IS NOT NULL THEN
  SELECT * INTO existing FROM public.whatsapp_conversations c
  WHERE c.id=p_existing_conversation_id AND c.company_id=p_company_id
   AND public.normalize_crm_phone(coalesce(nullif(btrim(c.customer_phone),''),c.customer_wa_id))=phone_;
  IF NOT FOUND OR (nullif(physical.meta_phone_number_id,'') IS NOT NULL
    AND existing.meta_phone_number_id IS DISTINCT FROM physical.meta_phone_number_id) THEN
   RAISE EXCEPTION 'whatsapp_conversation_context_mismatch' USING ERRCODE='22023';
  END IF;
  private_:=existing.route_key='investment';
 END IF;
 -- SQL202: an explicit investment request is private on the unified Barka line too.
 -- Only explicit canonical private context. Legacy investor flags, project
 -- geography, names and model guesses never convert an ordinary contact.
 private_:=coalesce(private_,false) OR EXISTS(
  SELECT 1 FROM public.clients c WHERE c.company_id=p_company_id
   AND coalesce(c.phone_normalized,public.normalize_crm_phone(c.phone))=phone_
   AND (c.lead_route='investment' OR (p_physical_route_key IN ('muscat','barka') AND EXISTS(
    SELECT 1 FROM public.client_requests r WHERE r.company_id=c.company_id AND r.client_id=c.id
     AND (r.route_key='investment' OR r.branch_key='investment')))));
 IF private_ THEN
  owner_:=crm_repair_private.investment_owner(p_company_id);
  IF owner_ IS NULL THEN RAISE EXCEPTION 'investment_owner_not_configured' USING ERRCODE='23514';END IF;
  RETURN jsonb_build_object('route_key','investment','assigned_to',owner_,
   'owner_only_inbox',true,'transport_route_key',p_physical_route_key);
 END IF;
 SELECT p.id INTO assignee_ FROM public.profiles p
 WHERE p.id=physical.assigned_to AND p.company_id=p_company_id AND p.is_active IS TRUE;
 RETURN jsonb_build_object('route_key',p_physical_route_key,'assigned_to',assignee_,
  'owner_only_inbox',physical.owner_only_inbox,'transport_route_key',p_physical_route_key);
END $fn$;
REVOKE ALL ON FUNCTION crm_repair_private.resolve_shared_whatsapp_business_route(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION crm_repair_private.resolve_shared_whatsapp_business_route(uuid,text,text,uuid) TO service_role;

DO $route$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_lead_routes WHERE route_key='barka' AND is_active IS TRUE
   AND nullif(btrim(meta_phone_number_id),'') IS NOT NULL) THEN
  RAISE EXCEPTION 'SQL202 requires an active Barka line';
 END IF;
END $route$;
UPDATE public.company_lead_routes SET transport_route_key='barka',updated_at=clock_timestamp()
WHERE route_key='investment';
