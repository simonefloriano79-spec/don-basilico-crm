// Coperto al tavolo (puro: cassa e server). Per ora solo la sede Università: 1 euro a persona, che la cassiera deve contare.
// Nell'ordine è una riga «Coperto» senza prodotto del menù: così entra in totale, comanda e Conti senza altro.
export const SEDI_COPERTO = ["universita"];
export const PREZZO_COPERTO = 1;
export const NOME_COPERTO = "Coperto";
export const ID_COPERTO = "coperto";

export const copertiValidi = (n: unknown) => Math.min(100, Math.max(0, Math.floor(Number(n) || 0)));

export const eCoperto = (r: { nomeSnapshot?: string | null; menuItemId?: string | null; sedeExtraId?: string | null }) =>
  r.nomeSnapshot === NOME_COPERTO && !r.menuItemId && !r.sedeExtraId;
