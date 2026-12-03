-- SQL200 rollback: restore the per-branch number (SQL153).
CREATE OR REPLACE FUNCTION public.crm_property_file_public(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l record; p record; v_rate numeric; v_date date; v_age int; v_dep numeric; v_new numeric;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into l from public.property_file_links where token = p_token;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into p from public.properties where id = l.property_id;
  if not found or coalesce(p.archived, false) or p.status in ('sold', 'not_available') then return jsonb_build_object('ok', false, 'error', 'not_available'); end if;
  update public.property_file_links set opened_count = opened_count + 1, last_opened_at = now() where token = p_token;
  if p.built_size > 0 then
    select r.rate_per_m2, r.study_date into v_rate, v_date from public.crm_build_cost_rates r where r.company_id = p.company_id and r.tier = coalesce(p.file_finish, 'متوسط');
    v_age := case when p.file_build_year is not null then greatest(0, extract(year from now())::int - p.file_build_year) end;
    v_new := round(p.built_size * v_rate, -2);
    v_dep := case when v_age is not null then least(0.85, v_age::numeric / 45 * 0.85) end;
  end if;
  return jsonb_build_object('ok', true,
    'type', p.type, 'area', p.area, 'wilayat', p.wilayat, 'status', p.status,
    'price', p.price, 'price_negotiable', p.price_negotiable, 'land_size', p.land_size, 'built_size', p.built_size,
    'bedrooms', p.bedrooms, 'bathrooms', p.bathrooms, 'images', to_jsonb(coalesce(p.images, '{}'::text[])),
    'details', p.public_details, 'electricity', p.electricity_connected, 'water', p.water_connected,
    'docs', p.file_docs, 'finish', p.file_finish, 'build_year', p.file_build_year,
    'cost', case when v_rate is null then null else jsonb_build_object('rate', v_rate, 'tier', coalesce(p.file_finish, 'متوسط'), 'study_date', v_date,
      'new_cost', v_new, 'age', v_age, 'depreciation', v_dep, 'now_cost', case when v_dep is not null then round(v_new * (1 - v_dep), -2) end) end,
    'branch_phone', case when p.branch_key = 'muscat' then '96871770030' else '96892344273' end);
end $function$;
