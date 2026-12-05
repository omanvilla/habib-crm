-- SQL223 (Ahmed 5 Dec 2026, «زبيدة خالة معن خلاص اشترت أرض … تلغيها من الأشخاص اللي ناسبهم»):
-- the price-study buyer match skips a request already satisfied by a purchase from us:
-- the client has a commission_collected deal that closed on/after (request created - 30 days).
-- A client who bought long ago and opened a NEW request later still shows.
CREATE OR REPLACE FUNCTION public.crm_price_study_buyers(p_study_id uuid)
 RETURNS TABLE(client_id uuid, name text, phone text, budget numeric, route text, request_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE s record; l record; v_price numeric; v_tok text; v_kind text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT EXISTS (
       SELECT 1 FROM public.profiles p JOIN public.owner_price_studies x ON x.company_id = p.company_id
        WHERE p.id = auth.uid() AND p.role = 'owner' AND p.is_active AND x.id = p_study_id) THEN
    RAISE EXCEPTION 'owner_only';
  END IF;
  SELECT x.* INTO s FROM public.owner_price_studies x WHERE x.id = p_study_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT o.* INTO l FROM public.owner_leads o
   WHERE o.id = coalesce(s.owner_lead_id, (SELECT t.owner_lead_id FROM public.tasks t WHERE t.id = s.task_id));
  IF NOT FOUND THEN RETURN; END IF;
  v_price := coalesce(public.crm_money(s.asking_price), public.crm_money(l.price));
  v_kind := crm_repair_private.owner_kind_norm(l.kind);
  v_tok := public.crm_area_token(l.area);
  IF v_kind IS NULL OR (v_tok IS NULL AND l.wilayat IS NULL) THEN RETURN; END IF;
  RETURN QUERY
    SELECT DISTINCT ON (q.client_id) q.client_id, coalesce(nullif(c.name, ''), 'عميل'), coalesce(c.phone_normalized, c.phone),
           public.crm_money(q.budget_max), c.lead_route, q.id
      FROM public.client_requests q
      JOIN public.clients c ON c.id = q.client_id
     WHERE q.company_id = l.company_id AND q.status = 'active' AND q.request_type = 'buyer'
       AND q.updated_at > now() - interval '90 days' AND q.client_id IS DISTINCT FROM l.client_id
       AND public.crm_money(q.budget_max) IS NOT NULL
       AND NOT coalesce(c.archived, false)
       AND NOT EXISTS (SELECT 1 FROM public.deals d
                        WHERE d.client_id = q.client_id AND d.stage = 'commission_collected'
                          AND d.merged_into_deal_id IS NULL
                          AND coalesce(d.closed_at, d.created_at) >= q.created_at - interval '30 days')
       AND (crm_repair_private.owner_kind_norm(q.property_type) = v_kind
            OR EXISTS (SELECT 1 FROM unnest(coalesce(q.property_types, '{}')) t WHERE crm_repair_private.owner_kind_norm(t) = v_kind))
       AND (v_price IS NULL OR public.crm_money(q.budget_max) BETWEEN v_price * 0.85 AND v_price * 1.3)
       AND (CASE WHEN v_tok IS NOT NULL THEN
              (q.preferred_area ILIKE '%' || v_tok || '%' OR EXISTS (SELECT 1 FROM unnest(coalesce(q.preferred_areas, '{}')) a WHERE a ILIKE '%' || v_tok || '%'))
            ELSE (q.wilayat ILIKE '%' || l.wilayat || '%' AND coalesce(q.preferred_area, '') = '') END)
     ORDER BY q.client_id, q.updated_at DESC;
END $function$;
