-- ANIMEVERSE — schema di base.
-- Eseguita dal proprietario del database. A runtime l'app fa `SET LOCAL ROLE animeverse_app`
-- in ogni transazione, quindi le policy RLS (0002) valgono sempre.
create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists unaccent;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'animeverse_app') then
    create role animeverse_app nologin nobypassrls;
  end if;
end $$;
do $$ begin execute format('grant animeverse_app to %I', current_user); end $$;

create schema if not exists app;
grant usage on schema app, public to animeverse_app;

-- Identità della richiesta, impostata dall'app per transazione.
create function app.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create function app.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('app.role', true), ''), 'anon') $$;
create function app.is_system() returns boolean language sql stable as $$ select app.role() = 'system' $$;
create function app.is_admin()  returns boolean language sql stable as $$ select app.role() in ('admin','system') $$;
create function app.can_edit()  returns boolean language sql stable as $$ select app.role() in ('editor','admin','system') $$;
create function app.can_moderate() returns boolean language sql stable as $$ select app.role() in ('moderator','admin','system') $$;

create function app.norm(t text) returns text language sql immutable parallel safe as
  $$ select lower(public.unaccent('public.unaccent'::regdictionary, coalesce(t,''))) $$;
create function app.touch() returns trigger language plpgsql as
  $$ begin new.updated_at := now(); return new; end $$;

create type user_role as enum ('user','moderator','editor','admin');
create type anime_format as enum ('TV','MOVIE','OVA','ONA','SPECIAL');
create type anime_status as enum ('FINISHED','AIRING','UPCOMING','HIATUS','CANCELLED','UNKNOWN');
create type anime_season as enum ('WINTER','SPRING','SUMMER','FALL');
create type list_status as enum ('WATCHING','PLANNED','COMPLETED','PAUSED','DROPPED');
create type content_status as enum ('VISIBLE','PENDING','REMOVED');
create type license_kind as enum ('OWNED','LICENSED','OPEN');       -- modalità A, B e licenze libere
create type source_provider as enum ('LOCAL_HLS','HLS','MP4','MUX','CLOUDFLARE');

-- ───────── Utenti: dati privati separati dal profilo pubblico ─────────
create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique check (length(email) <= 254),
  password_hash text not null,
  role user_role not null default 'user',
  suspended_until timestamptz,
  suspension_reason text,
  terms_accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create table profiles (
  user_id uuid primary key references users on delete cascade,
  username citext not null unique check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  display_name text not null check (length(display_name) between 1 and 40),
  bio text not null default '' check (length(bio) <= 300),
  avatar_hue int not null default 0 check (avatar_hue between 0 and 359),
  avatar_url text,
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);
create table user_preferences (
  user_id uuid primary key references users on delete cascade,
  audio_lang text not null default 'ja',
  subtitle_lang text not null default 'it',
  autoplay_next boolean not null default true,
  auto_skip_intro boolean not null default false,
  record_history boolean not null default true,
  updated_at timestamptz not null default now()
);
create table sessions (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text not null default ''
);
create index on sessions (user_id);
create index on sessions (expires_at);
create table auth_tokens (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('RESET_PASSWORD')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index on auth_tokens (user_id);

-- ───────── Catalogo ─────────
create table genres (
  id int generated always as identity primary key,
  slug text not null unique, name text not null
);
create table studios (
  id int generated always as identity primary key,
  slug text not null unique, name text not null
);
create table anime (
  id int generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(title) between 1 and 300),     -- internazionale / italiano
  title_original text,
  title_alt text[] not null default '{}',
  description text not null default '',
  description_credit text,       -- es. "Wikipedia, CC BY-SA 4.0"
  description_url text,
  format anime_format not null,
  status anime_status not null default 'UNKNOWN',
  year int check (year between 1900 and 2100),
  season anime_season,
  start_date date, end_date date,
  episode_count int check (episode_count > 0),
  duration_min int check (duration_min > 0),
  age_rating text check (age_rating in ('T','6+','10+','14+','16+','18+')),
  director text,
  audio_langs text[] not null default '{}',
  subtitle_langs text[] not null default '{}',
  territories text[] not null default '{}',   -- vuoto = nessuna limitazione dichiarata
  poster_url text, banner_url text, trailer_url text,
  image_rights text,                         -- obbligatorio se c'è un'immagine caricata
  base_popularity int not null default 0,
  score numeric(4,2), score_count int not null default 0,
  rank_score numeric(5,3) not null default 0,
  external_ids jsonb not null default '{}',
  metadata_source text not null default 'editoriale',
  is_published boolean not null default true,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((poster_url is null and banner_url is null) or length(coalesce(image_rights,'')) > 0)
);
create unique index on anime ((external_ids->>'wikidata')) where external_ids ? 'wikidata';
create index on anime (base_popularity desc);
create index on anime (rank_score desc);
create index on anime (year desc, season);
create index on anime (format, status);
create index on anime using gin (search_text gin_trgm_ops);
create function app.anime_search() returns trigger language plpgsql as $$ begin
  new.search_text := app.norm(concat_ws(' ', new.title, new.title_original, array_to_string(new.title_alt,' ')));
  new.updated_at := now(); return new; end $$;
create trigger anime_search before insert or update of title,title_original,title_alt,description,status,episode_count,poster_url,banner_url
  on anime for each row execute function app.anime_search();

create table anime_genres (anime_id int references anime on delete cascade, genre_id int references genres on delete cascade, primary key (anime_id, genre_id));
create index on anime_genres (genre_id);
create table anime_studios (anime_id int references anime on delete cascade, studio_id int references studios on delete cascade, primary key (anime_id, studio_id));
create index on anime_studios (studio_id);

create table seasons (
  id int generated always as identity primary key,
  anime_id int not null references anime on delete cascade,
  number int not null check (number >= 0), title text not null default '',
  unique (anime_id, number), unique (id, anime_id)
);
create table episodes (
  id int generated always as identity primary key,
  anime_id int not null references anime on delete cascade,
  season_id int not null,
  number int not null check (number >= 0),
  title text not null default '',
  synopsis text not null default '',
  duration_sec int check (duration_sec > 0),
  aired_at timestamptz,
  intro_start int, intro_end int, outro_start int, outro_end int,
  is_premium boolean not null default false,
  is_published boolean not null default true,
  metadata_source text not null default 'editoriale',
  created_at timestamptz not null default now(),
  foreign key (season_id, anime_id) references seasons (id, anime_id) on delete cascade,
  unique (season_id, number),
  check (intro_start is null or intro_end > intro_start),
  check (outro_start is null or outro_end > outro_start)
);
create index on episodes (anime_id);
create index on episodes (aired_at desc);

-- Nessun video senza una licenza registrata: license_id è NOT NULL.
create table licenses (
  id int generated always as identity primary key,
  name text not null, kind license_kind not null, holder text not null,
  proof_url text, attribution text not null default '',
  territories text[] not null default '{}',   -- vuoto = mondo
  starts_at timestamptz, ends_at timestamptz,
  watch_party_allowed boolean not null default false,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create table video_sources (
  id int generated always as identity primary key,
  episode_id int not null references episodes on delete cascade,
  license_id int not null references licenses on delete restrict,
  provider source_provider not null,
  ref text not null check (length(ref) between 1 and 1000),
  priority int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (episode_id, provider, ref)
);
create index on video_sources (license_id);
create table official_links (              -- modalità C
  id int generated always as identity primary key,
  anime_id int not null references anime on delete cascade,
  platform text not null, url text not null check (url ~ '^https://'),
  unique (anime_id, url)
);

-- ───────── Libreria personale ─────────
create table list_entries (
  user_id uuid not null references users on delete cascade,
  anime_id int not null references anime on delete cascade,
  status list_status, is_favorite boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, anime_id), check (status is not null or is_favorite)
);
create index on list_entries (anime_id);
create trigger t before update on list_entries for each row execute function app.touch();
create table custom_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  title text not null check (length(title) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  is_public boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on custom_lists (user_id);
create trigger t before update on custom_lists for each row execute function app.touch();
create table custom_list_items (
  list_id uuid not null references custom_lists on delete cascade,
  anime_id int not null references anime on delete cascade,
  note text not null default '' check (length(note) <= 200),
  position int not null default 0, added_at timestamptz not null default now(),
  primary key (list_id, anime_id)
);
create table watch_progress (
  user_id uuid not null references users on delete cascade,
  episode_id int not null references episodes on delete cascade,
  position_sec int not null check (position_sec >= 0),
  duration_sec int not null check (duration_sec > 0),
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);
create index on watch_progress (user_id, updated_at desc);
create index on watch_progress (episode_id);
create table watch_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  episode_id int not null references episodes on delete cascade,
  day date not null default current_date,
  seconds int not null default 0 check (seconds >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, episode_id, day)
);
create index on watch_history (day);
create index on watch_history (episode_id);
create table ratings (
  user_id uuid not null references users on delete cascade,
  anime_id int not null references anime on delete cascade,
  score int not null check (score between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (user_id, anime_id)
);
create index on ratings (anime_id);

-- ───────── Community ─────────
create table reviews (
  id int generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  anime_id int not null references anime on delete cascade,
  score int not null check (score between 1 and 10),
  title text not null check (length(title) between 3 and 120),
  body text not null check (length(body) between 40 and 8000),
  has_spoiler boolean not null default false,
  status content_status not null default 'VISIBLE',
  helpful_count int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id, anime_id)
);
create index on reviews (anime_id);
create trigger t before update of title, body, has_spoiler on reviews for each row execute function app.touch();
create table review_votes (
  review_id int not null references reviews on delete cascade,
  user_id uuid not null references users on delete cascade, primary key (review_id, user_id)
);
create table discussions (
  id int generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  anime_id int references anime on delete set null,
  title text not null check (length(title) between 5 and 140),
  body text not null check (length(body) between 1 and 8000),
  has_spoiler boolean not null default false,
  status content_status not null default 'VISIBLE',
  is_locked boolean not null default false,
  comment_count int not null default 0,
  created_at timestamptz not null default now(), last_activity_at timestamptz not null default now()
);
create index on discussions (last_activity_at desc);
create index on discussions (anime_id);
create table comments (
  id int generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  anime_id int references anime on delete cascade,
  episode_id int references episodes on delete cascade,
  discussion_id int references discussions on delete cascade,
  parent_id int references comments on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  has_spoiler boolean not null default false,
  status content_status not null default 'VISIBLE',
  created_at timestamptz not null default now(),
  check (num_nonnulls(anime_id, episode_id, discussion_id) = 1)
);
create index on comments (anime_id, created_at desc);
create index on comments (episode_id, created_at desc);
create index on comments (discussion_id, created_at);
create index on comments (parent_id);
create index on comments (user_id);
create table follows (
  follower_id uuid not null references users on delete cascade,
  followed_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id), check (follower_id <> followed_id)
);
create index on follows (followed_id);
create table activities (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('COMPLETED','FAVORITE','REVIEW','DISCUSSION','LIST')),
  anime_id int references anime on delete cascade,
  link text not null, label text not null default '',
  created_at timestamptz not null default now()
);
create index on activities (created_at desc);
create index on activities (user_id, created_at desc);
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  kind text not null, body text not null, link text not null,
  read_at timestamptz, created_at timestamptz not null default now()
);
create index on notifications (user_id, created_at desc);
create table title_requests (
  id int generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  title text not null check (length(title) between 2 and 160),
  note text not null default '' check (length(note) <= 500),
  status text not null default 'OPEN' check (status in ('OPEN','PLANNED','DONE','REJECTED')),
  staff_reply text not null default '', vote_count int not null default 0,
  created_at timestamptz not null default now()
);
create unique index on title_requests (app.norm(title)) where status in ('OPEN','PLANNED');
create table request_votes (
  request_id int not null references title_requests on delete cascade,
  user_id uuid not null references users on delete cascade, primary key (request_id, user_id)
);
create table parties (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{8}$'),
  host_id uuid not null references users on delete cascade,
  episode_id int not null references episodes on delete cascade,
  is_playing boolean not null default false,
  position_sec double precision not null default 0 check (position_sec >= 0),
  state_at timestamptz not null default now(), version int not null default 0,
  created_at timestamptz not null default now(), ended_at timestamptz
);
create table party_members (
  party_id uuid not null references parties on delete cascade,
  user_id uuid not null references users on delete cascade,
  last_seen_at timestamptz not null default now(), primary key (party_id, user_id)
);
create table party_messages (
  id bigint generated always as identity primary key,
  party_id uuid not null references parties on delete cascade,
  user_id uuid not null references users on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index on party_messages (party_id, id);

-- ───────── Fiducia e sicurezza ─────────
create table reports (
  id int generated always as identity primary key,
  reporter_id uuid references users on delete set null,
  target_type text not null check (target_type in ('REVIEW','COMMENT','DISCUSSION','PROFILE')),
  target_id text not null, reason text not null check (reason in ('SPAM','ABUSE','SPOILER','ILLEGAL','OTHER')),
  details text not null default '' check (length(details) <= 1000),
  status text not null default 'OPEN' check (status in ('OPEN','ACTIONED','DISMISSED')),
  handled_by uuid references users on delete set null, handled_at timestamptz,
  created_at timestamptz not null default now(), unique (reporter_id, target_type, target_id)
);
create table copyright_claims (
  id int generated always as identity primary key,
  claimant text not null, email text not null, work text not null, url text not null,
  statement text not null check (length(statement) between 20 and 4000),
  status text not null default 'OPEN' check (status in ('OPEN','UPHELD','REJECTED')),
  resolution text not null default '', handled_by uuid references users on delete set null, handled_at timestamptz,
  created_at timestamptz not null default now()
);
create table audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references users on delete set null,
  action text not null, target text not null default '', details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on audit_log (created_at desc);
create table rate_limits (key text primary key, hits int not null, reset_at timestamptz not null);

-- ───────── Business e configurazione ─────────
create table subscriptions (
  user_id uuid primary key references users on delete cascade,
  plan text not null default 'PREMIUM' check (plan in ('PREMIUM')),
  status text not null check (status in ('ACTIVE','TRIALING','PAST_DUE','CANCELED')),
  origin text not null check (origin in ('STRIPE','MANUAL')),
  stripe_customer_id text unique, stripe_subscription_id text unique,
  current_period_end timestamptz, updated_at timestamptz not null default now()
);
create table billing_events (id text primary key, type text not null, received_at timestamptz not null default now());
create table banners (
  id int generated always as identity primary key,
  anime_id int not null references anime on delete cascade,
  kicker text not null default '', tagline text not null default '',
  position int not null default 0, is_active boolean not null default true,
  starts_at timestamptz, ends_at timestamptz
);
create table home_sections (
  key text primary key, title text not null, position int not null, is_enabled boolean not null default true
);
create table settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table analytics_daily (day date not null default current_date, metric text not null, key text not null default '', count int not null default 0, primary key (day, metric, key));
create table anime_embeddings (
  anime_id int primary key references anime on delete cascade,
  model text not null, content_hash text not null, vector real[] not null
);

create table anime_summaries (
  anime_id int primary key references anime on delete cascade,
  model text not null, content_hash text not null, body text not null, created_at timestamptz not null default now()
);

insert into home_sections (key, title, position) values
 ('continue','Continua a guardare',1),('featured','In evidenza',2),('recent_episodes','Episodi appena usciti',3),
 ('for_you','Consigliati per te',4),('season','Anime della stagione',5),('weekly','Classifica della settimana',6),
 ('watchable','Guardabili qui',7),('popular','I più popolari',8),('latest','Ultime uscite',9),
 ('my_list','La mia lista',10),('upcoming','In arrivo',11),('community','Dalla community',12);
insert into settings (key, value) values
 ('ai', '{"enabled":true,"dailyFree":15,"dailyPremium":150}'), ('ads', '{"enabled":false}');
