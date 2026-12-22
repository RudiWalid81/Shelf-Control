alter table public.push_preferences
  add column if not exists reminder_time time not null default '08:00',
  add column if not exists timezone text not null default 'Europe/Berlin';

-- Run the sender every minute; each account is filtered by its own local time.
select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'shelf-control-expiry-push'),
  schedule := '* * * * *'
);
