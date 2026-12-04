-- SQL206 (audit 4 Dec 2026, item 2.1 / B7, Ahmed «نعم الهدر، لازم تصلح موضوع الهدر»): Instagram discovery ran every
-- (Applied live on 4 Dec as "sql204_instagram_discovery_hourly"; renumbered SQL206 because another thread merged its own SQL204 at the same time.)
-- 5 minutes (288 edge calls/day, ~3,500 REST calls) while 241 posts wait for review since October. Hourly at :52 UTC
-- (= :52 Muscat, ~22 min after the 9:30 Buffer reel). Reversible: select cron.alter_job(<jobid>, schedule := '1-59/5 * * * *');
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'habib_instagram_media_discovery'),
                      schedule := '52 * * * *');
