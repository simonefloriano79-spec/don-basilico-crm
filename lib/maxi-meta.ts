// «Maxi metà e metà», solo in cassa (puro: lo usano la schermata e il server, così il prezzo è lo stesso).
// - Si paga la somma delle due pizze al piatto (7,50 + 12 = 19,50), di qualunque colore. Niente focacce e calzoni.
// - Le aggiunte valgono su tutta la pizza: si contano una volta (anche se messe su tutte e due le metà) e per la maxi
//   si moltiplicano come sulle altre maxi (×2). Il supplemento dell'impasto resta quello normale.
// - La riga resta una pizza maxi: il nome finisce con «(Maxi)», così i conteggi delle pizze non cambiano.
import { prezzoAggiunte, type VoceIngrediente } from "@/lib/compensazione";

export const CATEGORIE_META = new Set(["pizze_rosse", "pizze_bianche", "menu_speciale"]);

// Salvato nella riga d'ordine (campo delle scelte, che le pizze normali non usano) per poterla riaprire e modificare.
export interface SceltaMaxiMeta {
  secondaId: string;
  rimossi: string[]; aggiunti: string[];     // prima metà
  rimossi2: string[]; aggiunti2: string[];   // seconda metà
  nota: string;
}

export const leggiMaxiMeta = (comboScelte: unknown): SceltaMaxiMeta | null => {
  const m = (comboScelte as { maxiMeta?: SceltaMaxiMeta } | null | undefined)?.maxiMeta;
  return m && typeof m.secondaId === "string" ? m : null;
};

// Lo stesso ingrediente su tutte e due le metà conta una volta sola (l'aggiunta è già su tutta la pizza).
export function unaVolta<T extends { id: string }>(prima: T[], seconda: T[]): T[] {
  return [...prima, ...seconda.filter((x) => !prima.some((y) => y.id === x.id))];
}

export function supplementoMaxiMeta(aggiunti: VoceIngrediente[], tolti: VoceIngrediente[], moltiplicatore: number): number {
  return prezzoAggiunte(aggiunti, tolti).supplemento * moltiplicatore;
}

export const nomeMaxiMeta = (prima: string, seconda: string) => `½ ${prima} + ½ ${seconda} (Maxi)`;

// Le righe di una metà nelle note: «½ DIAVOLA», poi cosa si toglie e cosa si aggiunge.
export function noteMeta(nome: string, senza: string[], con: string[]): string[] {
  return [`½ ${nome.toUpperCase()}`, senza.length ? `Senza: ${senza.join(", ")}` : "", con.length ? `Con: ${con.join(", ")}` : ""].filter(Boolean);
}
