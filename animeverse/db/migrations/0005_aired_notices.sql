-- Puntata appena trasmessa: avvisa chi sta seguendo la serie, anche quando il video non è sul sito.
-- Una volta sola per episodio; niente avvisi per puntate uscite prima che il titolo entrasse in lista.
create function app.notify_aired() returns int language plpgsql security definer set search_path = public as $$
declare n int; begin
  insert into notifications (user_id, kind, body, link)
    select l.user_id, 'EPISODE', a.title || ': è uscito l''episodio ' || e.number, '/anime/' || a.slug || '?ep=' || e.id || '#episodi'
    from episodes e join anime a on a.id = e.anime_id join list_entries l on l.anime_id = a.id and l.status = 'WATCHING'
    where e.aired_at between now() - interval '2 days' and now() and e.aired_at > l.created_at and e.is_published and a.is_published
      and not exists (select 1 from notifications x where x.user_id = l.user_id and x.kind = 'EPISODE'
        and x.link in ('/guarda/' || e.id, '/anime/' || a.slug || '?ep=' || e.id || '#episodi'));
  get diagnostics n = row_count; return n; end $$;
revoke all on function app.notify_aired() from public, animeverse_app;
