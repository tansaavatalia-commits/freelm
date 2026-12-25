-- Video pubblicati dai titolari sui propri canali YouTube e mostrati con il player di YouTube.
alter type source_provider add value if not exists 'YOUTUBE';
alter type license_kind add value if not exists 'EMBED';

alter table video_sources
  add column audio text[] not null default '{}',   -- lingue audio, la prima è quella predefinita
  add column subs text[] not null default '{}',    -- sottotitoli disponibili
  add column start_sec int check (start_sec >= 0), -- inizio dell'episodio dentro un video che ne contiene più di uno
  add column end_sec int,
  add column checked_at timestamptz,
  add constraint video_sources_range check (end_sec is null or end_sec > coalesce(start_sec, 0));
alter table video_sources drop constraint video_sources_episode_id_provider_ref_key;
create unique index video_sources_once on video_sources (episode_id, provider, ref, coalesce(start_sec, 0));
create index video_sources_active on video_sources (episode_id) where is_active;

-- Titoli del momento, scelti in redazione: più alto = prima.
alter table anime add column trend int not null default 0;
create index anime_trend on anime (trend desc, base_popularity desc);

-- Le regole di YouTube vietano di far pagare l'accesso ai suoi video: lo impedisce anche il database.
create function app.youtube_is_free() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if tg_table_name = 'video_sources' then
    if new.provider::text = 'YOUTUBE' and exists (select 1 from episodes where id = new.episode_id and is_premium) then
      raise exception 'Un episodio Premium non può usare un video di YouTube.' using errcode = '23514'; end if;
  elsif new.is_premium and exists (select 1 from video_sources where episode_id = new.id and provider::text = 'YOUTUBE') then
    raise exception 'Un video di YouTube non può essere riservato a Premium.' using errcode = '23514'; end if;
  return new; end $$;
create trigger youtube_free before insert or update of provider, episode_id on video_sources for each row execute function app.youtube_is_free();
create trigger youtube_free before update of is_premium on episodes for each row execute function app.youtube_is_free();

-- Un'importazione di molti episodi insieme non deve riempire le notifiche.
create or replace function app.on_source() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if current_setting('app.quiet', true) = 'on' then return null; end if;
  insert into notifications (user_id, kind, body, link)
    select l.user_id, 'EPISODE', a.title || ': episodio ' || e.number || ' disponibile', '/guarda/' || e.id
    from episodes e join anime a on a.id = e.anime_id join list_entries l on l.anime_id = a.id and l.status = 'WATCHING'
    where e.id = new.episode_id and new.is_active and e.is_published
      and not exists (select 1 from notifications n where n.user_id = l.user_id and n.kind = 'EPISODE' and n.link = '/guarda/' || e.id);
  return null; end $$;

-- Cosa si può guardare di un titolo: quanti episodi, in che lingua, e il video da cui prendere l'anteprima.
create function app.watch_info(aid int) returns table (n int, dub boolean, sub boolean, first_id int, thumb text)
language sql stable security definer set search_path = public as $$
  with s as (select e.id, se.number sn, e.number en, v.provider::text p, v.ref, v.audio, v.subs, v.start_sec, v.priority
    from episodes e join seasons se on se.id = e.season_id join video_sources v on v.episode_id = e.id join licenses l on l.id = v.license_id
    where e.anime_id = aid and e.is_published and v.is_active and l.revoked_at is null
      and (l.starts_at is null or l.starts_at <= now()) and (l.ends_at is null or l.ends_at > now()))
  select count(distinct id)::int, coalesce(bool_or('it' = any (audio)), false), coalesce(bool_or('it' = any (subs)), false),
    (array_agg(id order by sn, en))[1], (array_agg(ref order by sn, en, coalesce(start_sec, 0), priority) filter (where p = 'YOUTUBE'))[1] from s $$;
create function app.episode_thumb(eid int) returns text language sql stable security definer set search_path = public as $$
  select ref from video_sources where episode_id = eid and is_active and provider::text = 'YOUTUBE' and coalesce(start_sec, 0) = 0 order by priority, id limit 1 $$;
create function app.watchable_it() returns setof int language sql stable security definer set search_path = public as $$
  select distinct e.anime_id from episodes e join video_sources s on s.episode_id = e.id join licenses l on l.id = s.license_id
  where e.is_published and s.is_active and l.revoked_at is null and ('it' = any (s.audio) or 'it' = any (s.subs))
    and (l.starts_at is null or l.starts_at <= now()) and (l.ends_at is null or l.ends_at > now()) $$;
grant execute on function app.watch_info(int), app.episode_thumb(int), app.watchable_it() to animeverse_app;

alter table episodes drop constraint episodes_season_id_anime_id_fkey;
alter table episodes add constraint episodes_season_id_anime_id_fkey foreign key (season_id, anime_id) references seasons (id, anime_id) on delete cascade on update cascade;

-- Unisce due schede dello stesso titolo arrivate da fonti diverse. I dati degli utenti seguono la scheda che resta.
create function app.merge_anime(keep int, gone int) returns void language plpgsql security definer set search_path = public as $$
declare r record; t record; begin
  if not app.is_system() then raise exception 'operazione riservata' using errcode = '42501'; end if;
  if keep = gone then return; end if;
  -- Stagioni con lo stesso numero: gli episodi mancanti passano a quella che resta.
  update episodes e set season_id = k.id, anime_id = keep from seasons g join seasons k on k.anime_id = keep and k.number = g.number
    where g.anime_id = gone and e.season_id = g.id and not exists (select 1 from episodes x where x.season_id = k.id and x.number = e.number);
  for r in select c.conrelid::regclass tbl, a.attname col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'anime'::regclass and array_length(c.conkey, 1) = 1 loop
    for t in execute format('select ctid from %s where %I = $1', r.tbl, r.col) using gone loop
      begin execute format('update %s set %I = $1 where ctid = $2', r.tbl, r.col) using keep, t.ctid;
      exception when unique_violation or foreign_key_violation then null; end; -- la scheda che resta ha già quel dato
    end loop;
  end loop;
  update anime k set external_ids = g.external_ids || k.external_ids, status = case when k.status = 'UNKNOWN' or g.status = 'AIRING' then g.status else k.status end,
    description = case when k.description = '' then g.description else k.description end, description_credit = case when k.description = '' then g.description_credit else k.description_credit end, description_url = case when k.description = '' then g.description_url else k.description_url end
    from anime g where k.id = keep and g.id = gone;
  delete from anime where id = gone; end $$;
revoke all on function app.merge_anime(int, int) from public;
grant execute on function app.merge_anime(int, int) to animeverse_app;

-- La home parte da ciò che si può guardare.
insert into home_sections (key, title, position) values ('watch_ita', 'In italiano: doppiati e sottotitolati', 3), ('watch_new', 'Novità 2025 e 2026', 4), ('watch_full', 'Da maratona: 10 episodi o più', 6) on conflict (key) do nothing;
update home_sections h set position = v.p, title = v.t from (values ('continue', 1, 'Continua a guardare'), ('watchable', 2, 'I titoli del momento'), ('for_you', 5, 'Consigliati per te'), ('my_list', 7, 'La mia lista'),
  ('recent_episodes', 8, 'Usciti in Giappone in questi giorni'), ('weekly', 9, 'Classifica della settimana'), ('season', 10, 'Anime della stagione'), ('popular', 11, 'I più popolari di sempre'), ('latest', 12, 'Ultime uscite'), ('upcoming', 13, 'In arrivo'), ('community', 14, 'Dalla community')) v(k, p, t) where h.key = v.k;
update home_sections set is_enabled = false, position = 15 where key = 'featured';
