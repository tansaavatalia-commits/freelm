-- Le serie intere vanno viste subito: molte altre hanno solo i primi episodi. Non tocca un ordine già cambiato in redazione.
update home_sections set title = 'Serie intere, dal primo all''ultimo episodio' where key = 'watch_full' and title = 'Da maratona: 10 episodi o più';
update home_sections set position = case key when 'watch_full' then 3 when 'watch_ita' then 4 when 'watch_new' then 5 when 'for_you' then 6 end
  where key in ('watch_full', 'watch_ita', 'watch_new', 'for_you')
    and (select array_agg(key::text order by position) from home_sections where key in ('watch_full', 'watch_ita', 'watch_new', 'for_you')) = array['watch_ita', 'watch_new', 'for_you', 'watch_full'];
