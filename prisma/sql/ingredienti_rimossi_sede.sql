-- Ingredienti comuni tolti per sempre da una pizzeria (nelle altre restano).
-- Da eseguire una volta nell'editor SQL di Supabase PRIMA di pubblicare il codice. Sicuro da rieseguire.

create table if not exists sedi_ingredienti_rimossi (
  sede_id uuid not null references sedi(id) on delete cascade,
  ingrediente_id uuid not null references ingredienti(id) on delete cascade,
  created_at timestamp(3) not null default now(),
  primary key (sede_id, ingrediente_id)
);
alter table sedi_ingredienti_rimossi enable row level security;

-- 2/12/2026, Pescara Nord: Nduja, Frutti di mare, Olive taggiasche, Capperi, Tarallo pugliese, Pistacchio crema, Pomodori secchi.
insert into sedi_ingredienti_rimossi (sede_id, ingrediente_id)
select 'f9ac5cd1-7041-449c-a03f-5fc136a631e5', id from ingredienti
where sede_id is null and id in (
  '5ade734c-2141-4cf9-8a93-8bf1b6afdfa4', '00732916-daef-4653-894d-a73b1ebff2bf', '9c45d699-94fe-4a69-b835-6e1438ecf21c',
  '7622747a-0a6b-40c4-87d1-d3490c5993bd', '5ed4a8a8-0f3c-4619-8586-2f709c21d18b', '0548994d-05fa-4d72-8592-7c25c7156ff2',
  '036c1681-11fd-4990-b9ae-53ceac548969')
on conflict do nothing;

-- Le due pizze che li usano non si vendono più a Pescara Nord («In vendita» spento solo lì).
insert into sede_menu_override (id, sede_id, menu_item_id, disponibile, note_sede, updated_at)
select gen_random_uuid(), 'f9ac5cd1-7041-449c-a03f-5fc136a631e5', id, false, 'Tolta: ingredienti non usati a Pescara Nord', now()
from menu_items where sede_id is null and nome in ('La Pascal', 'Frutti di Mare')
on conflict (sede_id, menu_item_id) do update set disponibile = false, esaurito_il = null, updated_at = now();

select
  (select count(*) from sedi_ingredienti_rimossi where sede_id = 'f9ac5cd1-7041-449c-a03f-5fc136a631e5') as ingredienti_tolti,
  (select count(*) from sede_menu_override o join menu_items m on m.id = o.menu_item_id
    where o.sede_id = 'f9ac5cd1-7041-449c-a03f-5fc136a631e5' and not o.disponibile and m.nome in ('La Pascal', 'Frutti di Mare')) as pizze_tolte;
