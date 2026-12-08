-- Numero di ordini Just Eat della serata, inserito a mano nella pagina Conti.
-- Da eseguire una volta nell'editor SQL di Supabase (dopo conti_je.sql). Sicuro da rieseguire.

alter table conti_je add column if not exists ordini integer not null default 0;
