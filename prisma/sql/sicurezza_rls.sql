-- Chiude le tabelle di CRM, app ordini e app rider all'API pubblica di Supabase.
-- Le app si collegano dal server come "postgres", che non è toccato da queste regole.
-- Non cancella dati, tabelle o colonne. Sicuro da rieseguire.
begin;
set local lock_timeout = '3s';

-- 1) Protezione sulle tabelle del rider, che erano scoperte (nessuna policy = nessun accesso pubblico)
alter table public.consegne enable row level security;
alter table public.fattorini enable row level security;
alter table public.fattorino_posizione enable row level security;

-- 2) Via l'accesso totale per chiunque si registri a Supabase (nessuna app lo usa)
drop policy if exists authenticated_full_access on public.clienti;
drop policy if exists authenticated_full_access on public.farine_speciali;
drop policy if exists authenticated_full_access on public.ingredienti;
drop policy if exists authenticated_full_access on public.menu_item_ingredienti;
drop policy if exists authenticated_full_access on public.menu_items;
drop policy if exists authenticated_full_access on public.ordine_items;
drop policy if exists authenticated_full_access on public.ordine_stati_log;
drop policy if exists authenticated_full_access on public.ordini;
drop policy if exists authenticated_full_access on public.sede_ingrediente_disabilitato;
drop policy if exists authenticated_full_access on public.sede_menu_extra;
drop policy if exists authenticated_full_access on public.sede_menu_override;
drop policy if exists authenticated_full_access on public.sedi;
drop policy if exists authenticated_full_access on public.utenti;

-- 3) Seconda serratura: i ruoli pubblici non hanno proprio il permesso sulle tabelle
revoke all on table
  public.clienti, public.codici_sconto, public.consegne, public.conti_je, public.eventi_app,
  public.farine_speciali, public.fattorini, public.fattorino_posizione, public.impasti,
  public.ingredienti, public.interazioni_log, public.menu_item_ingredienti, public.menu_items,
  public.ordine_items, public.ordine_stati_log, public.ordini, public.ordini_contatori_giornalieri,
  public.ordini_vocali, public.otp_richieste, public.push_iscrizioni, public.push_token_nativi,
  public.registro_ordini_online, public.registro_zone_consegna, public.sede_ingrediente_disabilitato,
  public.sede_menu_extra, public.sede_menu_override, public.sedi, public.sedi_copertura,
  public.sedi_impasti, public.sedi_ingredienti_rimossi, public.sedi_pizza_maxi, public.slot_cucina,
  public.utenti, public.vendite_banco
from anon, authenticated;

-- 4) Le tabelle create in futuro nascono già senza permessi pubblici
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

commit;

-- NB: per una tabella nuova resta buona norma aggiungere anche
--   alter table public.<nome> enable row level security;
