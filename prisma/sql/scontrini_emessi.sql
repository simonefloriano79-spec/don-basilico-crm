-- Scontrini degli ordini usciti dalla cassa (quelli a cifra libera stanno in scontrini_liberi). Importi in centesimi.
-- L'id è quello dello scontrino sul PC cassa (ordine o quota del conto diviso): registrarlo due volte non conta due volte.
-- Da eseguire una volta in Supabase → SQL Editor. Si può rieseguire senza danni.
create table if not exists scontrini_emessi (
  id         uuid primary key,
  sede_id    uuid not null,
  giorno     date not null,
  categoria  text not null check (categoria in ('asporto', 'tavolo', 'domicilio')),
  contanti   integer not null default 0 check (contanti >= 0),
  pos        integer not null default 0 check (pos >= 0),
  created_at timestamptz not null default now()
);
create index if not exists scontrini_emessi_giorno on scontrini_emessi (giorno, sede_id);
alter table scontrini_emessi enable row level security;
