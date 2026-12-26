-- Sito in due lingue: l'inglese è la lingua principale, l'italiano resta per chi lo sceglie.
alter table anime add title_en text, add slug_en text, add description_en text, add description_en_credit text, add description_en_url text;
alter table genres add name_en text;
alter table home_sections add title_en text;
create unique index anime_slug_en on anime (slug_en) where slug_en is not null;
create unique index anime_slug_public on anime ((coalesce(slug_en,slug)));

update genres g set name_en=x.n from (values ('azione','Action'),('avventura','Adventure'),('commedia','Comedy'),('dramma','Drama'),('fantasy','Fantasy'),('fantascienza','Sci-fi'),('romance','Romance'),('mistero','Mystery'),
  ('horror','Horror'),('thriller','Thriller'),('psicologico','Psychological'),('soprannaturale','Supernatural'),('scolastico','School'),('slice-of-life','Slice of life'),('mecha','Mecha'),('isekai','Isekai'),('sport','Sports'),
  ('musica','Music'),('storico','Historical'),('maho-shojo','Magical girl'),('dark-fantasy','Dark fantasy'),('post-apocalittico','Post-apocalyptic'),('cyberpunk','Cyberpunk'),('vampiri','Vampires'),('viaggi-nel-tempo','Time travel'),
  ('formazione','Coming of age'),('harem','Harem'),('ecchi','Ecchi'),('boys-love','Boys'' love'),('yuri','Yuri'),('famiglia','Family'),('militare','Military')) x(s,n) where g.slug=x.s;
update home_sections h set title_en=x.n from (values ('continue','Continue watching'),('watchable','Popular right now'),('watch_full','Complete series, first to last episode'),('watch_ita','Dubbed or subtitled in Italian'),
  ('watch_new','New in 2025 and 2026'),('for_you','Picked for you'),('my_list','My list'),('recent_episodes','Just aired in Japan'),('weekly','This week''s ranking'),('season','This season''s anime'),
  ('popular','All-time favourites'),('latest','Latest releases'),('upcoming','Coming soon'),('community','From the community'),('featured','Featured')) x(k,n) where h.key=x.k;

create or replace function app.anime_search() returns trigger language plpgsql as $$ begin
  new.search_text := app.norm(concat_ws(' ', new.title_en, new.title, new.title_original, array_to_string(new.title_alt,' ')));
  new.updated_at := now(); return new; end $$;
drop trigger anime_search on anime;
create trigger anime_search before insert or update of title,title_en,title_original,title_alt,description,status,episode_count,poster_url,banner_url on anime for each row execute function app.anime_search();

-- Stesse query per le due lingue: con search_path "en, public" i nomi anime, genres, seasons e home_sections indicano queste viste.
-- security_invoker: valgono i permessi e le regole di riga di chi interroga, come sulla tabella.
create schema en;
create view en.anime with (security_invoker=true) as select a.id,coalesce(a.slug_en,a.slug) slug,coalesce(a.title_en,a.title) title,a.title_original,
  case when a.title_en is null or a.title_en=a.title then a.title_alt else array_append(array_remove(a.title_alt,a.title_en),a.title) end title_alt,
  coalesce(a.description_en,'') description,case when a.description_en is not null then a.description_en_credit end description_credit,case when a.description_en is not null then a.description_en_url end description_url,
  a.format,a.status,a.year,a.season,a.start_date,a.end_date,a.episode_count,a.duration_min,a.age_rating,a.director,a.audio_langs,a.subtitle_langs,a.territories,a.poster_url,a.banner_url,a.trailer_url,a.image_rights,
  a.base_popularity,a.score,a.score_count,a.rank_score,a.external_ids,a.metadata_source,a.is_published,a.search_text,a.created_at,a.updated_at,a.trend from public.anime a;
create view en.genres with (security_invoker=true) as select id,slug,coalesce(name_en,name) as name from public.genres;
create view en.home_sections with (security_invoker=true) as select key,coalesce(title_en,title) title,position,is_enabled from public.home_sections;
create view en.seasons with (security_invoker=true) as select id,anime_id,number,case title when 'Speciali' then 'Specials' else regexp_replace(title,'^Stagione (\d+)$','Season \1') end title from public.seasons;
grant usage on schema en to animeverse_app;
grant select on all tables in schema en to animeverse_app;

-- Le visite si contano per id: gli indirizzi cambiano con la lingua.
create or replace function app.weekly_ranking(lim int) returns table (anime_id int, points int) language sql stable security definer set search_path = public as $$
  select x.anime_id, sum(x.p)::int from (
    select e.anime_id, 3 as p from watch_history h join episodes e on e.id = h.episode_id where h.day > current_date - 7
    union all select l.anime_id, 2 from list_entries l where l.updated_at > now() - interval '7 days'
    union all select r.anime_id, 2 from ratings r where r.updated_at > now() - interval '7 days'
    union all select c.anime_id, 1 from comments c where c.anime_id is not null and c.created_at > now() - interval '7 days'
    union all select a.id, d.count from analytics_daily d join anime a on d.key in (a.slug, a.id::text) where d.metric = 'anime_view' and d.day > current_date - 7
  ) x join anime a on a.id = x.anime_id and a.is_published group by 1 order by 2 desc, 1 limit least(lim, 50) $$;
