-- DeFit push reminders. Run once in the SQL Editor (DeFin project, after defit.sql).
create table if not exists public.defit_push_subs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  ua text,
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
create table if not exists public.defit_reminders (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  title text not null,
  body text not null default '',
  enabled boolean not null default true,
  days int[] not null default '{1,2,3,4,5}',      -- ISO weekdays: 1 = Mon … 7 = Sun
  start_min int not null default 540,              -- minutes from midnight, local time
  end_min int not null default 1080,
  every_min int not null default 60 check (every_min between 15 and 480),
  tz text not null default 'Europe/Warsaw',
  last_slot text,                                  -- "YYYY-MM-DD:minute" of the last sent slot
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.defit_push_subs enable row level security;
alter table public.defit_reminders enable row level security;
drop policy if exists "defit_push_subs own" on public.defit_push_subs;
create policy "defit_push_subs own" on public.defit_push_subs
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "defit_reminders own" on public.defit_reminders;
create policy "defit_reminders own" on public.defit_reminders
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.defit_push_subs, public.defit_reminders to authenticated;

-- Every 5 minutes call the Edge Function that sends due reminders.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'defit-push-tick';
select cron.schedule('defit-push-tick', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://kaiishbdzmpeojnverve.supabase.co/functions/v1/defit-push-tick',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
