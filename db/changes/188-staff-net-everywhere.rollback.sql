-- Rollback of SQL188: the notes come back from the copy (only rows not edited since), the function and the policy as after SQL186.
-- The WhatsApp screen mask is in crm-whatsapp-chat.js (revert that commit).
SET LOCAL lock_timeout = '10s';
UPDATE public.owner_leads l SET notes = b.notes
  FROM crm_repair_private.owner_leads_notes_sql188 b
 WHERE b.owner_lead_id = l.id AND l.notes = crm_repair_private.strip_study_net(b.notes);
DO $$ DECLARE d text := pg_get_functiondef('public.crm_price_studies_pending()'::regprocedure); BEGIN
  d := replace(d, 'case when public.my_role() = ''owner'' then s.owner_message end as owner_message,', 's.owner_message,');
  d := replace(d, 'case when public.my_role() = ''owner'' then s.owner_report_path end as owner_report_path,', 's.owner_report_path,');
  EXECUTE d;
END $$;
DROP POLICY IF EXISTS crm_price_studies_staff_read ON storage.objects;
CREATE POLICY crm_price_studies_staff_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'price-studies'
         AND ((SELECT public.my_role()) = 'owner'
              OR ((SELECT public.my_role()) IN ('manager', 'agent') AND name NOT ILIKE '%internal%.pdf')));
-- the copy table and strip_study_net are kept (history); drop them by hand only with Ahmed's OK.
