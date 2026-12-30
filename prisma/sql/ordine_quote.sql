-- «Dividi il conto»: ogni riga è una quota già pagata di un ordine (asporto o tavolo). Importi in centesimi.
-- Da eseguire una volta in Supabase → SQL Editor. Si può rieseguire senza danni.
create table if not exists ordine_quote (
  id         uuid primary key default gen_random_uuid(),
  ordine_id  uuid not null references ordini(id) on delete cascade,
  tipo       text not null check (tipo in ('cose', 'parti')),
  metodo     text not null check (metodo in ('contanti', 'pos')),
  centesimi  integer not null check (centesimi > 0),
  -- Parti uguali: quante quote mancavano compresa questa (l'ultima vale 1).
  parti      integer,
  -- Ognuno le sue cose: [{ "itemId": "...", "n": 2 }]
  righe      jsonb not null default '[]'::jsonb,
  utente_id  uuid,
  created_at timestamptz not null default now()
);
create index if not exists ordine_quote_ordine on ordine_quote (ordine_id);
alter table ordine_quote enable row level security;
