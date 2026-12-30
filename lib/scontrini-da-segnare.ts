// Gli scontrini degli ordini restano annotati su questo PC finché non sono usciti E segnati nei Conti.
import type { DatiScontrino, Voce } from "@/lib/scontrino";

type DaSegnare = { id: string; sedeId: string; categoria: string; contanti: number; pos: number; quando: string };

const CHIAVE = "db-scontrini-da-segnare";
const TRE_GIORNI = 3 * 86400000;
const inCorso = new Set<string>();

function leggi(): DaSegnare[] {
  try { return JSON.parse(localStorage.getItem(CHIAVE) ?? "[]"); } catch { return []; }
}
const salva = (lista: DaSegnare[]) => localStorage.setItem(CHIAVE, JSON.stringify(lista));

export function annota(ordine: any, dati: DatiScontrino) {
  const parti = dati.pagamenti ?? [{ metodo: dati.metodo as "contanti" | "pos", centesimi: dati.totale }];
  const per = (m: string) => parti.filter((p) => p.metodo === m).reduce((a, p) => a + p.centesimi, 0);
  const voce = { id: dati.ordineId, sedeId: ordine.sedeId, categoria: ordine.tipo, contanti: per("contanti"), pos: per("pos"), quando: new Date().toISOString() };
  salva([...leggi().filter((x) => x.id !== voce.id && Date.now() - new Date(x.quando).getTime() < TRE_GIORNI), voce]);
}

/** Manda ai Conti quelli usciti dalla cassa (o fatti dal rider); se la connessione manca si riprova al giro dopo. */
export function segnaUsciti(registro: Record<string, Voce>) {
  for (const x of leggi()) {
    if (!["emesso", "rider"].includes(registro[x.id]?.stato ?? "") || inCorso.has(x.id)) continue;
    inCorso.add(x.id);
    fetch("/api/conti/scontrino-emesso", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) })
      .then((r) => { if (r.ok) salva(leggi().filter((y) => y.id !== x.id)); })
      .catch(() => {})
      .finally(() => inCorso.delete(x.id));
  }
}
