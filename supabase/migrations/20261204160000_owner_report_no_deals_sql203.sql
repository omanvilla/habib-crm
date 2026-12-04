-- SQL203 (Ahmed 4 Dec 2026, rulebook 5.13): an owner study never names a real sale (ours or anyone's).
-- «اساسا المفروض ما نتكلم نحن هذا بكم بتاع، هذا بكم صار ... لازم تلغي من تقارير من اليوم ورايح».
-- price-study reads the owner message and the owner PDF when it pulls the files (a report with a sale goes back to the
-- pricing run as files_failed) and again before it sends (held as approved). The verdict is kept here so a clean report is
-- read once: null = not read yet, 'clean', or 'mentions_sales: <quote>'.
alter table public.owner_price_studies add column if not exists owner_report_check text;
comment on column public.owner_price_studies.owner_report_check is
  'SQL203 rulebook 5.13: null = owner PDF not read yet, clean, or mentions_sales: <quote>. A study is never sent unless clean.';
