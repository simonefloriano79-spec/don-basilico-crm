// «Dividi il conto» (puro: cassa e server). Tutto in centesimi.
// Due modi: «cose» (ognuno paga i suoi pezzi) e «parti» (quello che resta diviso in parti uguali).
// Si possono mischiare solo in quest'ordine: dopo la prima parte uguale i soldi non sono più legati ai pezzi.
export type MetodoQuota = "contanti" | "pos";
export type Scelta = { itemId: string; n: number };
export type Quota = { id: string; tipo: "cose" | "parti"; metodo: MetodoQuota; centesimi: number; parti: number | null; righe: Scelta[] };
export type Richiesta = { tipo: "cose"; righe: Scelta[] } | { tipo: "parti"; parti: number };

export const MAX_PARTI = 100;

export const centesimiDi = (v: unknown) => Math.round((parseFloat(String(v ?? 0)) || 0) * 100);

export const pagato = (quote: Quota[]) => quote.reduce((a, q) => a + q.centesimi, 0);

/** Quanti pezzi di ogni riga sono già stati pagati «a cose». */
export function pezziPagati(quote: Quota[]): Record<string, number> {
  const p: Record<string, number> = {};
  for (const q of quote) for (const r of q.righe ?? []) p[r.itemId] = (p[r.itemId] ?? 0) + r.n;
  return p;
}

/** Quante quote uguali mancano ancora (0 = divisione in parti non iniziata). */
export function partiMancanti(quote: Quota[]): number {
  const ultima = [...quote].reverse().find((q) => q.tipo === "parti");
  return ultima ? Math.max(1, (ultima.parti ?? 1) - 1) : 0;
}

/** Valore della prossima quota, oppure il motivo per cui non si può fare. */
export function calcolaQuota(ordine: any, quote: Quota[], r: Richiesta): { centesimi: number; parti: number | null; righe: Scelta[] } | { errore: string } {
  const totale = centesimiDi(ordine.totale);
  const resta = totale - pagato(quote);
  if (resta <= 0) return { errore: "Il conto è già pagato" };

  if (r.tipo === "parti") {
    const n = Math.floor(Number(r.parti));
    if (!(n >= 1 && n <= MAX_PARTI)) return { errore: `Scrivi in quante persone (da 1 a ${MAX_PARTI})` };
    // I centesimi che avanzano finiscono sull'ultima quota.
    const centesimi = n === 1 ? resta : Math.floor(resta / n);
    if (centesimi <= 0) return { errore: "Troppe persone per questo importo" };
    return { centesimi, parti: n, righe: [] };
  }

  if (quote.some((q) => q.tipo === "parti")) return { errore: "Il resto è già diviso in parti uguali" };
  const gia = pezziPagati(quote);
  const items: any[] = ordine.items ?? [];
  let lordo = 0, scelti = 0, rimasti = 0, tutti = 0;
  const righe: Scelta[] = [];
  for (const i of items) {
    const prezzo = centesimiDi(i.prezzoSnapshot);
    lordo += prezzo * i.quantita;
    const liberi = i.quantita - (gia[i.id] ?? 0);
    const n = Math.floor(Number(r.righe.find((x) => x.itemId === i.id)?.n ?? 0));
    if (n < 0 || n > liberi) return { errore: "Questi pezzi risultano già pagati: riapri il conto" };
    if (prezzo > 0) rimasti += liberi;
    if (n > 0) { righe.push({ itemId: i.id, n }); scelti += prezzo * n; if (prezzo > 0) tutti += n; }
  }
  if (!scelti) return { errore: "Tocca quello che paga questa persona" };
  // Con uno sconto ogni pezzo vale in proporzione; chi paga gli ultimi pezzi paga esattamente quello che resta.
  const centesimi = tutti >= rimasti ? resta : Math.min(resta, Math.round((scelti * totale) / lordo));
  if (centesimi <= 0) return { errore: "Importo non valido" };
  return { centesimi, parti: null, righe };
}
