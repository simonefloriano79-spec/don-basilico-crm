-- SOLO IN EMERGENZA: riporta tutto com'era prima di sicurezza_rls.sql (riapre la falla).
begin;
set local lock_timeout = '3s';

alter table public.consegne disable row level security;
alter table public.fattorini disable row level security;
alter table public.fattorino_posizione disable row level security;

create policy authenticated_full_access on public.clienti for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.farine_speciali for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.ingredienti for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.menu_item_ingredienti for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.menu_items for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.ordine_items for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.ordine_stati_log for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.ordini for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.sede_ingrediente_disabilitato for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.sede_menu_extra for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.sede_menu_override for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.sedi for all to authenticated using (true) with check (true);
create policy authenticated_full_access on public.utenti for all to authenticated using (true) with check (true);

grant all on table
  public.clienti, public.codici_sconto, public.consegne, public.conti_je, public.eventi_app,
  public.farine_speciali, public.fattorini, public.fattorino_posizione, public.impasti,
  public.ingredienti, public.interazioni_log, public.menu_item_ingredienti, public.menu_items,
  public.ordine_items, public.ordine_stati_log, public.ordini, public.ordini_contatori_giornalieri,
  public.ordini_vocali, public.otp_richieste, public.push_iscrizioni, public.push_token_nativi,
  public.registro_ordini_online, public.registro_zone_consegna, public.sede_ingrediente_disabilitato,
  public.sede_menu_extra, public.sede_menu_override, public.sedi, public.sedi_copertura,
  public.sedi_impasti, public.sedi_ingredienti_rimossi, public.sedi_pizza_maxi, public.slot_cucina,
  public.utenti, public.vendite_banco
to anon, authenticated;

alter default privileges for role postgres in schema public grant all on tables to anon, authenticated;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated;

commit;
