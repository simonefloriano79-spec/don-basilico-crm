// Cosa va in friggitoria (secondo foglietto della comanda): i prodotti della categoria «fritti», anche quando stanno
// dentro un «Menù Combo». Le patatine messe come aggiunta su una pizza restano sulla comanda, non qui.
// Le salse (categoria «extra») escono insieme ai fritti, in fondo; da sole non fanno stampare il foglietto.
import { leggiComboConfig } from "@/lib/combo";

export interface RigaFritti {
  nome: string;
  qty: number;
  note?: string;
}

export interface ItemPerFritti {
  nomeSnapshot: string;
  quantita: number;
  noteItem?: string | null;
  menuItem?: { categoria: string; comboConfig?: unknown } | null;
  // Prodotto aggiunto dalla singola pizzeria (non sta nel menù comune).
  sedeExtra?: { categoria: string } | null;
}

export const CATEGORIE_FOGLIETTO = ["fritti", "extra"] as const;

// Id di tutti i prodotti contenuti nei combo dell'ordine: servono i loro nomi e categorie.
export function idComponentiCombo(items: ItemPerFritti[]): string[] {
  return Array.from(new Set(items.flatMap((i) =>
    i.menuItem?.categoria === "combo" ? leggiComboConfig(i.menuItem.comboConfig)?.componenti.map((c) => c.id) ?? [] : [])));
}

// `componenti` = id → nome e categoria dei soli componenti dei combo che sono fritti o salse. Righe uguali si sommano.
export function frittiDellOrdine(items: ItemPerFritti[], componenti: Map<string, { nome: string; categoria: string }>): RigaFritti[] {
  const fritti = new Map<string, RigaFritti>();
  const salse = new Map<string, RigaFritti>();
  const aggiungi = (categoria: string | undefined, nome: string, qty: number, note?: string) => {
    const righe = categoria === "fritti" ? fritti : categoria === "extra" ? salse : null;
    if (!righe) return;
    const chiave = `${nome}|${note ?? ""}`;
    const riga = righe.get(chiave);
    if (riga) riga.qty += qty;
    else righe.set(chiave, { nome, qty, ...(note ? { note } : {}) });
  };
  for (const i of items) {
    if (i.menuItem?.categoria === "combo") {
      for (const c of leggiComboConfig(i.menuItem.comboConfig)?.componenti ?? []) {
        const comp = componenti.get(c.id);
        if (comp) aggiungi(comp.categoria, comp.nome, c.qta * i.quantita);
      }
    } else aggiungi(i.menuItem?.categoria ?? i.sedeExtra?.categoria, i.nomeSnapshot, i.quantita, i.noteItem?.trim() || undefined);
  }
  return fritti.size ? [...Array.from(fritti.values()), ...Array.from(salse.values())] : [];
}
