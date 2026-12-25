-- Richieste di chi vuole comprare uno spazio pubblicitario. Le legge solo un amministratore.
create table ad_requests (
  id int generated always as identity primary key,
  business text not null check (length(business) between 2 and 120), email text not null check (length(email) <= 200),
  website text check (website ~ '^https?://' and length(website) <= 300),
  placement text not null check (placement in ('HOME','ANIME','BOTH')), message text not null default '' check (length(message) <= 2000),
  status text not null default 'OPEN' check (status in ('OPEN','DONE')), created_at timestamptz not null default now()
);
create index on ad_requests (status, created_at desc);
alter table ad_requests enable row level security;
grant select, insert, update, delete on ad_requests to animeverse_app;
create policy p_ins on ad_requests for insert with check (status = 'OPEN');
create policy p_read on ad_requests for select using (app.is_admin());
create policy p_upd on ad_requests for update using (app.is_admin()) with check (app.is_admin());
create policy p_del on ad_requests for delete using (app.is_admin());
create or replace function app.cleanup() returns void language sql security definer set search_path = public as $$
  delete from sessions where expires_at < now(); delete from auth_tokens where expires_at < now();
  delete from rate_limits where reset_at < now() - interval '1 hour';
  delete from notifications where created_at < now() - interval '180 days';
  delete from ad_requests where created_at < now() - interval '12 months';
  delete from parties where created_at < now() - interval '2 days'; $$;
