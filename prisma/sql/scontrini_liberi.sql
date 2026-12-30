-- Scontrini battuti a cifra libera (tasti «Just Eat» e «SCONTATO»). Importi in centesimi.
-- L'id è quello dello scontrino sul PC cassa: registrarlo due volte non conta due volte.
-- Da eseguire una volta in Supabase → SQL Editor. Si può rieseguire senza danni.
create table if not exists scontrini_liberi (
  id         uuid primary key,
  sede_id    uuid not null,
  giorno     date not null,
  tipo       text not null check (tipo in ('justeat', 'scontato')),
  metodo     text not null check (metodo in ('contanti', 'pos')),
  centesimi  integer not null check (centesimi > 0),
  utente_id  uuid,
  created_at timestamptz not null default now()
);
create index if not exists scontrini_liberi_giorno on scontrini_liberi (giorno, sede_id);
alter table scontrini_liberi enable row level security;
