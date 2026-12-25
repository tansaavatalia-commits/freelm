-- Ricavi: affiliazioni e sponsor. Tutto spento finché un admin non inserisce i propri codici.
create table partners (
  id int generated always as identity primary key,
  name text not null unique check (length(name) between 1 and 60),
  kind text not null check (kind in ('STREAMING','SHOP')),
  label text not null default '' check (length(label) <= 80),
  -- STREAMING: host delle pagine ufficiali a cui si applica (es. crunchyroll.com); {url} = pagina ufficiale
  -- SHOP: {title} = titolo dell'anime
  host text not null default '',
  url_template text not null check (url_template ~ '^https://[a-z0-9.-]+/'),
  position int not null default 0, is_active boolean not null default false,
  check (kind <> 'STREAMING' or (host <> '' and url_template like '%{url}%')),
  check (kind <> 'SHOP' or url_template like '%{title}%')
);
create table sponsors (
  id int generated always as identity primary key,
  name text not null check (length(name) between 1 and 80),
  title text not null check (length(title) between 1 and 90), body text not null default '' check (length(body) <= 200),
  url text not null check (url ~ '^https://'), image_url text check (image_url ~ '^/uploads/'),
  placement text not null check (placement in ('HOME','ANIME')), is_active boolean not null default false,
  starts_at timestamptz, ends_at timestamptz, created_at timestamptz not null default now()
);
alter table partners enable row level security;
alter table sponsors enable row level security;
grant select, insert, update, delete on partners, sponsors to animeverse_app;
create policy p_read on partners for select using (is_active or app.is_admin());
create policy p_write on partners for all using (app.is_admin()) with check (app.is_admin());
create policy p_read on sponsors for select using ((is_active and coalesce(starts_at,'-infinity') <= now() and coalesce(ends_at,'infinity') > now()) or app.is_admin());
create policy p_write on sponsors for all using (app.is_admin()) with check (app.is_admin());
