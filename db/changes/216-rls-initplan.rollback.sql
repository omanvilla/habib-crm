-- SQL216 rollback: the 7 policies back to auth.uid() per row (same as before 5 Dec 2026).
ALTER POLICY "owner reads notes" ON public.crm_owner_notes
  USING (company_id IN (SELECT profiles.company_id FROM public.profiles
                        WHERE profiles.id = auth.uid() AND profiles.role = 'owner'));
ALTER POLICY "staff write notes" ON public.crm_owner_notes
  WITH CHECK ((created_by = auth.uid()) AND (company_id IN (SELECT p.company_id FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = ANY (ARRAY['owner','manager','agent']) AND p.is_active IS NOT FALSE))
    AND ((conversation_id IS NULL) OR (EXISTS (SELECT 1 FROM public.whatsapp_conversations w
      WHERE w.id = crm_owner_notes.conversation_id AND w.company_id = crm_owner_notes.company_id))));
ALTER POLICY client_behavior_owner_select ON public.client_behavior
  USING (EXISTS (SELECT 1 FROM public.profiles p
                 WHERE p.id = auth.uid() AND p.role = 'owner' AND p.company_id = client_behavior.company_id));
ALTER POLICY "owner approves outreach" ON public.whatsapp_outreach_queue
  USING (company_id IN (SELECT profiles.company_id FROM public.profiles
                        WHERE profiles.id = auth.uid() AND profiles.role = 'owner'));
ALTER POLICY "owner reads outreach" ON public.whatsapp_outreach_queue
  USING (company_id IN (SELECT profiles.company_id FROM public.profiles
                        WHERE profiles.id = auth.uid() AND profiles.role = 'owner'));
ALTER POLICY "owner reads alert replies" ON public.owner_alert_replies
  USING (EXISTS (SELECT 1 FROM public.profiles p
                 WHERE p.id = auth.uid() AND p.role = 'owner' AND p.is_active IS NOT FALSE
                   AND p.company_id = owner_alert_replies.company_id));
ALTER POLICY "owner reads prompts" ON public.whatsapp_agent_prompts
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'owner'));
