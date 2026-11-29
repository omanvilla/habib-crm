-- SQL174 (29 Nov 2026, Ahmed: «تعالجوا الموضوع من جذوره»): road distances from each property's own location.
-- The reply agent answered «كم تبعد عن مسقط» for the Rumais villa with the Sumhan villas' saved answer (30 km), because no
-- distance of its own was written anywhere. Now the agent reads the property's coordinates from map_url (short links resolved),
-- asks the OSRM road router once for the drive to fixed places (start of Muscat at Al Maabilah, Muscat airport, Barka centre)
-- and keeps the result here, keyed by the map_url it came from (a changed location is computed again).
-- Service role only (the agent and the reply audit); nothing in the CRM reads it, so RLS on with no policy.
create table if not exists public.property_distances (
  property_id uuid primary key references public.properties(id) on delete cascade,
  src text not null,                -- the map_url the coordinates came from
  lat double precision,
  lng double precision,
  items jsonb not null default '[]'::jsonb,  -- [{name, km, min}]
  error text,
  computed_at timestamptz not null default now()
);
alter table public.property_distances enable row level security;
revoke all on public.property_distances from anon, authenticated;
comment on table public.property_distances is 'SQL174: road distance from each property to fixed places, written by whatsapp-reply-agent (OSRM), read by the agent and the reply audit';
