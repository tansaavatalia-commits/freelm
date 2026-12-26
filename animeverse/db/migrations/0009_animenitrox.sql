-- Il sito prende il nome AnimeNitrox e si rivolge anche a chi guarda con i sottotitoli in inglese.
update licenses set name = 'Contenuti originali ANIMENITROX', holder = 'ANIMENITROX', attribution = replace(attribution, 'ANIMEVERSE', 'ANIMENITROX')
  where name = 'Contenuti originali ANIMEVERSE' and not exists (select 1 from licenses where name = 'Contenuti originali ANIMENITROX');
update anime set title = replace(title, 'ANIMEVERSE', 'ANIMENITROX') where slug = 'prova-tecnica';

drop function app.watch_info(int);
create function app.watch_info(aid int) returns table (n int, dub boolean, sub boolean, dub_en boolean, sub_en boolean, first_id int, thumb text)
language sql stable security definer set search_path = public as $$
  with s as (select e.id, se.number sn, e.number en, v.provider::text p, v.ref, v.audio, v.subs, v.start_sec, v.priority
    from episodes e join seasons se on se.id = e.season_id join video_sources v on v.episode_id = e.id join licenses l on l.id = v.license_id
    where e.anime_id = aid and e.is_published and v.is_active and l.revoked_at is null
      and (l.starts_at is null or l.starts_at <= now()) and (l.ends_at is null or l.ends_at > now()))
  select count(distinct id)::int, coalesce(bool_or('it' = any (audio)), false), coalesce(bool_or('it' = any (subs)), false),
    coalesce(bool_or('en' = any (audio)), false), coalesce(bool_or('en' = any (subs)), false),
    -- Le stagioni speciali (numero 0) vengono dopo le altre.
    (array_agg(id order by sn = 0, sn, en))[1], (array_agg(ref order by sn = 0, sn, en, coalesce(start_sec, 0), priority) filter (where p = 'YOUTUBE'))[1] from s $$;
grant execute on function app.watch_info(int) to animeverse_app;
