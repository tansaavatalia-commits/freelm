-- Row Level Security: ogni tabella è chiusa per default, le policy aprono il minimo.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' and tablename <> 'schema_migrations' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to animeverse_app', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to animeverse_app;
-- Il ruolo di un utente si cambia solo da admin (trigger sotto), l'audit log è append-only.
revoke update, delete on audit_log, billing_events from animeverse_app;

-- Dati privati
create policy p_all on users for all using (app.is_admin() or id = app.uid()) with check (app.is_admin() or id = app.uid());
create policy p_all on user_preferences for all using (user_id = app.uid() or app.is_system()) with check (user_id = app.uid() or app.is_system());
create policy p_all on sessions for all using (user_id = app.uid() or app.is_admin()) with check (app.is_system());
create policy p_all on auth_tokens for all using (app.is_system()) with check (app.is_system());
create policy p_all on rate_limits for all using (app.is_system()) with check (app.is_system());
create policy p_read on audit_log for select using (app.is_admin());
create policy p_add on audit_log for insert with check (app.is_system() or (actor_id = app.uid() and app.role() <> 'user'));
create policy p_all on billing_events for all using (app.is_system()) with check (app.is_system());
create policy p_read on subscriptions for select using (user_id = app.uid() or app.is_admin());
create policy p_write on subscriptions for all using (app.is_admin()) with check (app.is_admin());

create function app.guard_user() returns trigger language plpgsql as $$ begin
  if not app.is_admin() and (new.role, new.suspended_until, new.email) is distinct from (old.role, old.suspended_until, old.email)
    and current_user = 'animeverse_app' then raise exception 'operazione riservata' using errcode = '42501'; end if;
  return new; end $$;
create trigger guard before update on users for each row execute function app.guard_user();

-- Profili
create policy p_read on profiles for select using (is_public or user_id = app.uid() or app.can_moderate());
create policy p_ins on profiles for insert with check (app.is_system());
create policy p_upd on profiles for update using (user_id = app.uid() or app.can_moderate()) with check (user_id = app.uid() or app.can_moderate());

-- Catalogo: lettura pubblica del pubblicato, scrittura agli editor
create policy p_read on anime for select using (is_published or app.can_edit());
create policy p_write on anime for all using (app.can_edit()) with check (app.can_edit());
create policy p_read on episodes for select using (app.can_edit() or (is_published and exists (select 1 from anime a where a.id = anime_id)));
create policy p_write on episodes for all using (app.can_edit()) with check (app.can_edit());
do $$ declare t text; begin
  foreach t in array array['genres','studios','anime_genres','anime_studios','seasons','official_links','banners','home_sections','anime_embeddings','anime_summaries'] loop
    execute format('create policy p_read on %I for select using (true)', t);
    execute format('create policy p_write on %I for all using (app.can_edit()) with check (app.can_edit())', t);
  end loop;
end $$;
create policy p_read on settings for select using (true);
create policy p_write on settings for all using (app.is_admin()) with check (app.is_admin());
-- Riferimenti ai video: mai visibili agli utenti. Le usa solo il playback service (ruolo system).
create policy p_all on video_sources for all using (app.can_edit()) with check (app.can_edit());
create policy p_all on licenses for all using (app.can_edit()) with check (app.can_edit());

-- Libreria personale: solo il proprietario
do $$ declare t text; begin
  foreach t in array array['list_entries','watch_progress','watch_history','ratings'] loop
    execute format('create policy p_all on %I for all using (user_id = app.uid() or app.is_system()) with check (user_id = app.uid() or app.is_system())', t);
  end loop;
end $$;
create policy p_read on custom_lists for select using (is_public or user_id = app.uid());
create policy p_write on custom_lists for all using (user_id = app.uid()) with check (user_id = app.uid());
create policy p_read on custom_list_items for select using (exists (select 1 from custom_lists l where l.id = list_id));
create policy p_write on custom_list_items for all
  using (exists (select 1 from custom_lists l where l.id = list_id and l.user_id = app.uid()))
  with check (exists (select 1 from custom_lists l where l.id = list_id and l.user_id = app.uid()));

-- Contenuti della community: pubblici se VISIBLE; l'autore crea e modifica, il moderatore decide lo stato
do $$ declare t text; begin
  foreach t in array array['reviews','discussions','comments'] loop
    execute format($f$create policy p_read on %I for select using (status = 'VISIBLE' or user_id = app.uid() or app.can_moderate())$f$, t);
    execute format('create policy p_ins on %I for insert with check (user_id = app.uid())', t);
    execute format('create policy p_upd on %I for update using (user_id = app.uid() or app.can_moderate()) with check (user_id = app.uid() or app.can_moderate())', t);
    execute format('create policy p_del on %I for delete using (user_id = app.uid() or app.is_admin())', t);
  end loop;
end $$;
create function app.guard_content() returns trigger language plpgsql as $$ begin
  if current_user = 'animeverse_app' and not app.can_moderate() then
    if new.user_id <> old.user_id then raise exception 'operazione riservata' using errcode = '42501'; end if;
    if new.status <> old.status then raise exception 'operazione riservata' using errcode = '42501'; end if;
  end if; return new; end $$;
create trigger guard before update on reviews for each row execute function app.guard_content();
create trigger guard before update on discussions for each row execute function app.guard_content();
create trigger guard before update on comments for each row execute function app.guard_content();

create policy p_read on review_votes for select using (user_id = app.uid());
create policy p_write on review_votes for all using (user_id = app.uid()) with check (user_id = app.uid()
  and not exists (select 1 from reviews r where r.id = review_id and r.user_id = app.uid()));
create policy p_read on follows for select using (true);
create policy p_write on follows for all using (follower_id = app.uid()) with check (follower_id = app.uid());
create policy p_read on activities for select using (exists (select 1 from profiles p where p.user_id = activities.user_id));
create policy p_ins on activities for insert with check (user_id = app.uid());
create policy p_del on activities for delete using (user_id = app.uid());
create policy p_read on notifications for select using (user_id = app.uid());
create policy p_upd on notifications for update using (user_id = app.uid()) with check (user_id = app.uid());
create policy p_del on notifications for delete using (user_id = app.uid());
create policy p_read on title_requests for select using (true);
create policy p_ins on title_requests for insert with check (user_id = app.uid() and status = 'OPEN');
create policy p_upd on title_requests for update using (app.can_edit()) with check (app.can_edit());
create policy p_del on title_requests for delete using (user_id = app.uid() or app.can_edit());
create policy p_all on request_votes for all using (user_id = app.uid()) with check (user_id = app.uid());

-- Watch party: visibile a host e membri. L'ingresso con codice passa da app.join_party.
create function app.in_party(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from party_members m where m.party_id = p and m.user_id = app.uid()) $$;
create policy p_read on parties for select using (host_id = app.uid() or app.in_party(id) or app.is_system());
create policy p_ins on parties for insert with check (host_id = app.uid());
create policy p_upd on parties for update using (host_id = app.uid() or app.is_system()) with check (host_id = app.uid() or app.is_system());
create policy p_read on party_members for select using (app.in_party(party_id));
create policy p_upd on party_members for update using (user_id = app.uid()) with check (user_id = app.uid());
create policy p_del on party_members for delete using (user_id = app.uid());
create policy p_read on party_messages for select using (app.in_party(party_id));
create policy p_ins on party_messages for insert with check (user_id = app.uid() and app.in_party(party_id));

create policy p_read on reports for select using (reporter_id = app.uid() or app.can_moderate());
create policy p_ins on reports for insert with check (reporter_id = app.uid() and status = 'OPEN');
create policy p_upd on reports for update using (app.can_moderate()) with check (app.can_moderate());
create policy p_ins on copyright_claims for insert with check (status = 'OPEN');
create policy p_read on copyright_claims for select using (app.is_admin());
create policy p_upd on copyright_claims for update using (app.is_admin()) with check (app.is_admin());
create policy p_read on analytics_daily for select using (app.role() in ('moderator','editor','admin','system'));
create policy p_write on analytics_daily for all using (app.is_system()) with check (app.is_system());
