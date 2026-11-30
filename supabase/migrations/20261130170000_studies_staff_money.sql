-- SQL186 (30 Nov 2026, Ahmed «نعم للثلاثة»: rulebook conflict ت4, 5.12): the price-studies screen gives owner net, commission and
-- the internal report to the owner (Ahmed) only. Staff still see the market value, our asking price and the negotiation margin.
-- The storage read policy for staff now skips every internal.pdf (review 30 Nov: the bucket was readable by staff on every path).
-- Rollback: 186-studies-staff-money.rollback.sql
SET LOCAL lock_timeout = '10s';
DO $$ DECLARE d text := pg_get_functiondef('public.crm_price_studies_pending()'::regprocedure); BEGIN
  IF md5(d) <> 'cbadf095b683057165be3bde071f2187'
     OR position('s.negotiation_margin, s.owner_net, s.commission, s.owner_message,' in d) = 0
     OR position('s.owner_report_path, s.internal_report_path,' in d) = 0 THEN
    RAISE EXCEPTION 'SQL186 refused: crm_price_studies_pending changed since SQL185, read it again first';
  END IF;
  d := replace(d, 's.negotiation_margin, s.owner_net, s.commission, s.owner_message,',
    's.negotiation_margin, case when public.my_role() = ''owner'' then s.owner_net end as owner_net, '
    || 'case when public.my_role() = ''owner'' then s.commission end as commission, s.owner_message,');
  d := replace(d, 's.owner_report_path, s.internal_report_path,',
    's.owner_report_path, case when public.my_role() = ''owner'' then s.internal_report_path end as internal_report_path,');
  EXECUTE d;
END $$;

DROP POLICY IF EXISTS crm_price_studies_staff_read ON storage.objects;
CREATE POLICY crm_price_studies_staff_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'price-studies'
         AND ((SELECT public.my_role()) = 'owner'
              OR ((SELECT public.my_role()) IN ('manager', 'agent') AND name NOT ILIKE '%internal%.pdf')));
