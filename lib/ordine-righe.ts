// Ordine delle righe su comanda e schermate (puro: server e cassa): prima tutto il mondo pizze e focacce, poi dolci,
// fritti, salse e bevande, con il coperto in fondo. Dentro lo stesso gruppo resta l'ordine in cui sono state aggiunte.
import { TRANCI } from "@/lib/banco";
import { NOME_COPERTO } from "@/lib/coperto";
import { pesoRiga } from "@/lib/peso-pizze";

const GRUPPO: Record<string, number> = { dolci: 1, fritti: 2, extra: 3, bevande: 4 };

export function gruppoRiga(categoria: string | null | undefined, nome: string): number {
  // I tranci non sono un prodotto del menù: si riconoscono dal nome.
  if (TRANCI.some((t) => t.nome === nome)) return 0;
  if (!categoria) return nome === NOME_COPERTO ? 5 : 0;
  // Il Rollè sta tra i dolci ma esce dal forno con le pizze.
  if (categoria === "dolci" && pesoRiga(categoria, nome, 1) > 0) return 0;
  return GRUPPO[categoria] ?? 0; // pizze, calzoni, focacce, speciali e menù combo
}

export function ordinaRighe<T>(righe: T[], leggi: (r: T) => [string | null | undefined, string]): T[] {
  return [...righe].sort((a, b) => gruppoRiga(...leggi(a)) - gruppoRiga(...leggi(b)));
}

// Da usare in `items:` nelle letture degli ordini, insieme a `conRigheOrdinate`.
export const RIGHE_CON_CATEGORIA = {
  include: { menuItem: { select: { categoria: true } }, sedeExtra: { select: { categoria: true } } },
} as const;

type RigaLetta = { nomeSnapshot: string; menuItem?: { categoria: string } | null; sedeExtra?: { categoria: string } | null };

export function conRigheOrdinate<R extends RigaLetta, O extends { items: R[] }>(ordine: O): O {
  return { ...ordine, items: ordinaRighe(ordine.items, (r) => [r.menuItem?.categoria ?? r.sedeExtra?.categoria, r.nomeSnapshot]) };
}
