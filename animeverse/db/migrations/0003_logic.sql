-- Contatori, notifiche e classifiche. SECURITY DEFINER dove serve aggregare dati
-- che le policy nascondono al singolo utente: escono solo aggregati.
create function app.refresh_score() returns trigger language plpgsql security definer set search_path = public as $$
declare aid int := coalesce(new.anime_id, old.anime_id); n int; m numeric; begin
  select count(*), avg(score) into n, m from ratings where anime_id = aid;
  -- media bayesiana: 5 voti virtuali da 6.5 evitano che un solo 10 domini la classifica
  update anime set score = m, score_count = n,
    rank_score = case when n = 0 then 0 else (n * m + 5 * 6.5) / (n + 5) end where id = aid;
  return null; end $$;
create trigger score after insert or update or delete on ratings for each row execute function app.refresh_score();

create function app.count_votes() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if tg_table_name = 'review_votes' then
    update reviews r set helpful_count = (select count(*) from review_votes v where v.review_id = r.id) where r.id = coalesce(new.review_id, old.review_id);
  else
    update title_requests r set vote_count = (select count(*) from request_votes v where v.request_id = r.id) where r.id = coalesce(new.request_id, old.request_id);
  end if; return null; end $$;
create trigger cnt after insert or delete on review_votes for each row execute function app.count_votes();
create trigger cnt after insert or delete on request_votes for each row execute function app.count_votes();

create function app.on_comment() returns trigger language plpgsql security definer set search_path = public as $$
declare who text; target uuid; url text; begin
  if new.discussion_id is not null and exists (select 1 from discussions where id = new.discussion_id and is_locked) then
    raise exception 'discussione chiusa' using errcode = 'P0001'; end if;
  if new.parent_id is not null and not exists (select 1 from comments p where p.id = new.parent_id and p.parent_id is null
      and (p.anime_id, p.episode_id, p.discussion_id) is not distinct from (new.anime_id, new.episode_id, new.discussion_id)) then
    raise exception 'risposta non valida' using errcode = 'P0001'; end if;
  if new.discussion_id is not null then
    update discussions set comment_count = comment_count + 1, last_activity_at = now() where id = new.discussion_id; end if;
  select display_name into who from profiles where user_id = new.user_id;
  url := case when new.discussion_id is not null then '/community/' || new.discussion_id
    when new.episode_id is not null then '/guarda/' || new.episode_id
    else (select '/anime/' || slug from anime where id = new.anime_id) end || '#commento-' || new.id;
  if new.parent_id is not null then select user_id into target from comments where id = new.parent_id;
  elsif new.discussion_id is not null then select user_id into target from discussions where id = new.discussion_id; end if;
  if target is not null and target <> new.user_id then
    insert into notifications (user_id, kind, body, link) values (target, 'REPLY', who || ' ti ha risposto', url); end if;
  return null; end $$;
create trigger notify after insert on comments for each row execute function app.on_comment();

create function app.on_follow() returns trigger language plpgsql security definer set search_path = public as $$ begin
  insert into notifications (user_id, kind, body, link)
    select new.followed_id, 'FOLLOW', display_name || ' ha iniziato a seguirti', '/u/' || username from profiles where user_id = new.follower_id;
  return null; end $$;
create trigger notify after insert on follows for each row execute function app.on_follow();

-- Nuovo episodio guardabile: avvisa chi sta seguendo la serie (una volta sola per episodio).
create function app.on_source() returns trigger language plpgsql security definer set search_path = public as $$ begin
  insert into notifications (user_id, kind, body, link)
    select l.user_id, 'EPISODE', a.title || ': episodio ' || e.number || ' disponibile', '/guarda/' || e.id
    from episodes e join anime a on a.id = e.anime_id join list_entries l on l.anime_id = a.id and l.status = 'WATCHING'
    where e.id = new.episode_id and new.is_active and e.is_published
      and not exists (select 1 from notifications n where n.user_id = l.user_id and n.kind = 'EPISODE' and n.link = '/guarda/' || e.id);
  return null; end $$;
create trigger notify after insert on video_sources for each row execute function app.on_source();

-- Episodi con almeno una sorgente attiva e una licenza valida ora (nessun riferimento esposto).
create function app.playable(eid int, ctry text default null) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from video_sources s join licenses l on l.id = s.license_id
    where s.episode_id = eid and s.is_active and l.revoked_at is null
      and (l.starts_at is null or l.starts_at <= now()) and (l.ends_at is null or l.ends_at > now())
      and (ctry is null or l.territories = '{}' or ctry = any (l.territories))) $$;
create function app.watchable_anime() returns setof int language sql stable security definer set search_path = public as $$
  select distinct e.anime_id from episodes e join video_sources s on s.episode_id = e.id join licenses l on l.id = s.license_id
  where e.is_published and s.is_active and l.revoked_at is null
    and (l.starts_at is null or l.starts_at <= now()) and (l.ends_at is null or l.ends_at > now()) $$;

create function app.weekly_ranking(lim int) returns table (anime_id int, points int) language sql stable security definer set search_path = public as $$
  select x.anime_id, sum(x.p)::int from (
    select e.anime_id, 3 as p from watch_history h join episodes e on e.id = h.episode_id where h.day > current_date - 7
    union all select l.anime_id, 2 from list_entries l where l.updated_at > now() - interval '7 days'
    union all select r.anime_id, 2 from ratings r where r.updated_at > now() - interval '7 days'
    union all select c.anime_id, 1 from comments c where c.anime_id is not null and c.created_at > now() - interval '7 days'
    union all select a.id, d.count from analytics_daily d join anime a on a.slug = d.key where d.metric = 'anime_view' and d.day > current_date - 7
  ) x join anime a on a.id = x.anime_id and a.is_published group by 1 order by 2 desc, 1 limit least(lim, 50) $$;

-- "Chi ha apprezzato X ha apprezzato anche Y": co-occorrenza anonima, minimo 2 utenti.
create function app.co_liked(ids int[]) returns table (anime_id int, n int) language sql stable security definer set search_path = public as $$
  with fans as (select distinct user_id from ratings where ratings.anime_id = any (ids) and score >= 7 and user_id is distinct from app.uid())
  select r.anime_id, count(*)::int from ratings r join fans f using (user_id)
  where r.score >= 7 and r.anime_id <> all (ids) group by 1 having count(*) >= 2 order by 2 desc limit 60 $$;

create function app.user_public_stats(uid uuid) returns table (completed int, watching int, reviews int, followers int, following int)
language sql stable security definer set search_path = public as $$
  select (select count(*) from list_entries where user_id = uid and status = 'COMPLETED')::int,
    (select count(*) from list_entries where user_id = uid and status = 'WATCHING')::int,
    (select count(*) from reviews r where r.user_id = uid and r.status = 'VISIBLE')::int,
    (select count(*) from follows where followed_id = uid)::int, (select count(*) from follows where follower_id = uid)::int
  where exists (select 1 from profiles where user_id = uid and (is_public or uid = app.uid())) $$;

create function app.join_party(c text) returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; n int; begin
  if app.uid() is null then return null; end if;
  select id into pid from parties where code = upper(c) and ended_at is null and created_at > now() - interval '12 hours' for update;
  if pid is null then return null; end if;
  select count(*) into n from party_members where party_id = pid and user_id <> app.uid() and last_seen_at > now() - interval '2 minutes';
  if n >= 20 then raise exception 'stanza piena' using errcode = 'P0001'; end if;
  insert into party_members (party_id, user_id) values (pid, app.uid()) on conflict (party_id, user_id) do update set last_seen_at = now();
  return pid; end $$;
create function app.notify_party() returns trigger language plpgsql as $$ begin
  perform pg_notify('party', to_jsonb(coalesce(new, old))->>(case when tg_table_name = 'parties' then 'id' else 'party_id' end));
  return null; end $$;
create trigger ping after update on parties for each row execute function app.notify_party();
create trigger ping after insert on party_messages for each row execute function app.notify_party();
create trigger ping after insert or delete on party_members for each row execute function app.notify_party();

create function app.hit(k text, max_hits int, win_seconds int) returns boolean language sql security definer set search_path = public as $$
  insert into rate_limits as r (key, hits, reset_at) values (k, 1, now() + make_interval(secs => win_seconds))
  on conflict (key) do update set hits = case when r.reset_at < now() then 1 else r.hits + 1 end,
    reset_at = case when r.reset_at < now() then excluded.reset_at else r.reset_at end
  returning hits <= max_hits $$;
create function app.track(m text, k text default '') returns void language sql security definer set search_path = public as $$
  insert into analytics_daily as a (metric, key, count) values (m, left(k, 200), 1)
  on conflict (day, metric, key) do update set count = a.count + 1 $$;
create function app.cleanup() returns void language sql security definer set search_path = public as $$
  delete from sessions where expires_at < now(); delete from auth_tokens where expires_at < now();
  delete from rate_limits where reset_at < now() - interval '1 hour';
  delete from notifications where created_at < now() - interval '180 days';
  delete from parties where created_at < now() - interval '2 days'; $$;

revoke all on all functions in schema app from public;
grant execute on all functions in schema app to animeverse_app;
