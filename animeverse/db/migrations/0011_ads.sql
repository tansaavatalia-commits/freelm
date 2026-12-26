-- Niente più affiliazione: i ricavi vengono da reti pubblicitarie, sponsor diretti e Premium.
drop table partners;
delete from analytics_daily where metric = 'affiliate_click';
-- Riassunti AI: uno per lingua.
alter table anime_summaries add lang text not null default 'it' check (lang in ('it','en'));
alter table anime_summaries drop constraint anime_summaries_pkey, add primary key (anime_id,lang);
