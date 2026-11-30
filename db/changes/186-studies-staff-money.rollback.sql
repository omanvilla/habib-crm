-- SQL186 rollback: the screen returns owner net, commission and the internal report path to every role again (as after SQL185).
DO $$ DECLARE d text := pg_get_functiondef('public.crm_price_studies_pending()'::regprocedure); BEGIN
  d := replace(d, 'case when public.my_role() = ''owner'' then s.owner_net end as owner_net, ', 's.owner_net, ');
  d := replace(d, 'case when public.my_role() = ''owner'' then s.commission end as commission, ', 's.commission, ');
  d := replace(d, 'case when public.my_role() = ''owner'' then s.internal_report_path end as internal_report_path,', 's.internal_report_path,');
  EXECUTE d;
END $$;
DROP POLICY IF EXISTS crm_price_studies_staff_read ON storage.objects;
CREATE POLICY crm_price_studies_staff_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'price-studies' AND (SELECT public.my_role()) = ANY (ARRAY['owner', 'manager', 'agent']));
