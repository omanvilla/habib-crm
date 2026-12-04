-- SQL210 (audit 4 Dec 2026, item 4.4): crm_unified_route_row() is a trigger function (SQL201) that anon/authenticated could
-- "execute". A trigger function can't run outside its trigger, so this is hygiene only; the triggers keep working (they run
-- as the table owner). whatsapp-save-system-token (verify_jwt off) was reviewed: it checks the caller's JWT itself and
-- allows only an active owner of the company, so it stays as is.
REVOKE ALL ON FUNCTION public.crm_unified_route_row() FROM PUBLIC, anon, authenticated;
