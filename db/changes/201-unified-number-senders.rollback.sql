-- Rollback SQL201: the switch off (the trigger and the two transfer functions then act as before SQL201).
-- Rows already moved to Barka stay on Barka (moving them back would send from the number Ahmed is silencing).
CREATE OR REPLACE FUNCTION public.crm_unified_number_on()
 RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$ SELECT false $function$;
