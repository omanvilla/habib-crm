-- SQL207 (audit 4 Dec 2026, item 3.1 / B1): one place for the targets.
-- (Applied live on 4 Dec as "sql205_branch_targets_single_source"; renumbered SQL207 because another thread merged its own SQL205 at the same time.)
-- Ahmed 4 Dec: inventory >= 10, 2 new qualified properties a week, 2 bookings or 4,000 commission a month,
-- 10 follow-ups a day (decision card 4 Dec: priority list first, at least 10), 5 done viewings a week.
-- crm_repair_private.branch_monthly_targets already held exactly these numbers, but only for October 2026, so from
-- November every screen fell back to the old hard-coded 3 bookings / 5,400 (crm_branch_target_snapshot). This adds the
-- same row for every month from November 2026 to June 2027 (existing rows untouched). Extend the rows before
-- July 2027 (PROJECT_HANDOFF note), or the screen falls back to the old defaults again.
insert into crm_repair_private.branch_monthly_targets
  (company_id, branch_key, month_start, inventory_target, weekly_new_properties_target, daily_followups_target,
   weekly_viewings_target, reservations_target, booking_commission_target, updated_at)
select t.company_id, t.branch_key, m::date, t.inventory_target, t.weekly_new_properties_target, t.daily_followups_target,
       t.weekly_viewings_target, t.reservations_target, t.booking_commission_target, now()
from crm_repair_private.branch_monthly_targets t
cross join generate_series('2026-11-01'::date, '2027-06-01'::date, interval '1 month') m
where t.month_start = '2026-10-01'
on conflict do nothing;

comment on table crm_repair_private.branch_monthly_targets is
  'SQL207 single source of truth for targets (Ahmed 4 Dec 2026). Morning report, compass and the office screen read here. '
  'The 3,000-by-20-Dec goal (rulebook 8.1) is a short goal inside the 4,000 monthly target.';
